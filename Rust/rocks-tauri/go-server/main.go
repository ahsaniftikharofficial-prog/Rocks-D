// Rocks D. Downloader — Go HTTP Server
// Replaces Python FastAPI. Single binary, instant startup, 3MB vs 150MB.
// Compiles to: server.exe (Windows) — drop into src-tauri/binaries/

package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/mux"
	"github.com/gorilla/websocket"
)

// ── Types ─────────────────────────────────────────────────────────────────────

type Job struct {
	ID       string  `json:"id"`
	URL      string  `json:"url"`
	Title    string  `json:"title"`
	Status   string  `json:"status"`   // pending|downloading|paused|complete|error|cancelled
	Progress float64 `json:"progress"`
	Speed    string  `json:"speed"`
	ETA      string  `json:"eta"`
	Quality  string  `json:"quality"`
	Task     string  `json:"task"`
	Error    string  `json:"error,omitempty"`
	FilePath string  `json:"file_path,omitempty"`
	proc     *exec.Cmd
	pid      int
	mu       sync.Mutex
}

type Quality struct {
	Label   string  `json:"label"`
	Height  int     `json:"height"`
	FPS     float64 `json:"fps,omitempty"`
	SizeStr string  `json:"size_str,omitempty"`
	Size    int64   `json:"size,omitempty"`
}

type VideoInfo struct {
	URL        string    `json:"url"`
	Title      string    `json:"title"`
	Thumbnail  string    `json:"thumbnail"`
	Uploader   string    `json:"uploader"`
	Duration   float64   `json:"duration,omitempty"`
	DurStr     string    `json:"duration_str,omitempty"`
	ViewCount  int64     `json:"view_count,omitempty"`
	UploadDate string    `json:"upload_date,omitempty"`
	Qualities  []Quality `json:"qualities"`
	IsQuick    bool      `json:"is_quick"`
}

// ── State ─────────────────────────────────────────────────────────────────────

var (
	jobs     = map[string]*Job{}
	jobsMu   sync.RWMutex
	clients  = map[*websocket.Conn]bool{}
	clientMu sync.RWMutex
	settings = loadSettings()
	upgrader = websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return true }}
	startTime = time.Now()
)

// ── Settings ──────────────────────────────────────────────────────────────────

func settingsPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".rocks_d", "settings.json")
}

func loadSettings() map[string]interface{} {
	s := map[string]interface{}{
		"save_dir":               filepath.Join(os.Getenv("USERPROFILE"), "Downloads"),
		"default_quality":        "1080p",
		"max_parallel_downloads": 2,
		"dl_engine":              "standard",
		"fetch_mode":             "fast",
		"sub_lang":               "en",
	}
	data, err := os.ReadFile(settingsPath())
	if err == nil {
		json.Unmarshal(data, &s)
	}
	return s
}

func saveSettings() {
	os.MkdirAll(filepath.Dir(settingsPath()), 0755)
	data, _ := json.MarshalIndent(settings, "", "  ")
	os.WriteFile(settingsPath(), data, 0644)
}

// ── Broadcast ─────────────────────────────────────────────────────────────────

func broadcast(payload interface{}) {
	data, err := json.Marshal(payload)
	if err != nil { return }
	clientMu.RLock()
	defer clientMu.RUnlock()
	for c := range clients {
		c.WriteMessage(websocket.TextMessage, data)
	}
}

// ── Tool detection ────────────────────────────────────────────────────────────

func findTool(names ...string) string {
	for _, name := range names {
		if p, err := exec.LookPath(name); err == nil { return p }
	}
	return names[0] // fallback to first — will fail gracefully
}

var (
	ytdlp  = findTool("yt-dlp", "yt-dlp.exe")
	ffmpeg = findTool("ffmpeg", "ffmpeg.exe")
)

// ── Helpers ───────────────────────────────────────────────────────────────────

func fmtDuration(secs float64) string {
	s := int(secs)
	h, m, sec := s/3600, (s%3600)/60, s%60
	if h > 0 { return fmt.Sprintf("%d:%02d:%02d", h, m, sec) }
	return fmt.Sprintf("%d:%02d", m, sec)
}

func fmtSize(b int64) string {
	if b <= 0 { return "" }
	switch {
	case b >= 1<<30: return fmt.Sprintf("%.1f GB", float64(b)/float64(1<<30))
	case b >= 1<<20: return fmt.Sprintf("%d MB",   b>>20)
	case b >= 1<<10: return fmt.Sprintf("%d KB",   b>>10)
	default:         return fmt.Sprintf("%d B",    b)
	}
}

func newID() string {
	return fmt.Sprintf("%x", time.Now().UnixNano())[:8]
}

func safeJob(j *Job) map[string]interface{} {
	j.mu.Lock()
	defer j.mu.Unlock()
	return map[string]interface{}{
		"id": j.ID, "url": j.URL, "title": j.Title,
		"status": j.Status, "progress": j.Progress,
		"speed": j.Speed, "eta": j.ETA,
		"quality": j.Quality, "task": j.Task,
		"error": j.Error, "file_path": j.FilePath,
	}
}

// ── Info endpoints ─────────────────────────────────────────────────────────────

func handleInfoQuick(w http.ResponseWriter, r *http.Request) {
	url := r.URL.Query().Get("url")
	if url == "" { http.Error(w, "url required", 400); return }

	result := VideoInfo{URL: url, IsQuick: true, Qualities: []Quality{}}
	var wg sync.WaitGroup

	// oEmbed (title + thumbnail — fast)
	wg.Add(1)
	go func() {
		defer wg.Done()
		resp, err := http.Get("https://www.youtube.com/oembed?url=" + url + "&format=json")
		if err != nil || resp.StatusCode != 200 { return }
		defer resp.Body.Close()
		var d map[string]interface{}
		if json.NewDecoder(resp.Body).Decode(&d) == nil {
			if t, ok := d["title"].(string); ok { result.Title = t }
			if t, ok := d["thumbnail_url"].(string); ok { result.Thumbnail = t }
			if t, ok := d["author_name"].(string); ok { result.Uploader = t }
		}
	}()

	// yt-dlp qualities (fast — no format checking)
	wg.Add(1)
	go func() {
		defer wg.Done()
		cmd := exec.Command(ytdlp,
			"--no-playlist", "--no-warnings", "--no-check-formats",
			"--dump-single-json", url)
		out, err := cmd.Output()
		if err != nil { return }
		var info map[string]interface{}
		if json.Unmarshal(out, &info) != nil { return }

		if result.Title == "" {
			if t, ok := info["title"].(string); ok { result.Title = t }
		}
		if result.Thumbnail == "" {
			if t, ok := info["thumbnail"].(string); ok { result.Thumbnail = t }
		}
		if d, ok := info["duration"].(float64); ok {
			result.Duration = d
			result.DurStr = fmtDuration(d)
		}

		hlMap := map[int]string{2160:"4K",1440:"1440p",1080:"1080p",720:"720p",480:"480p",360:"360p",240:"240p",144:"144p"}
		seen := map[int]bool{}
		if fmts, ok := info["formats"].([]interface{}); ok {
			for _, f := range fmts {
				fm, _ := f.(map[string]interface{})
				if fm == nil { continue }
				h := int(fm["height"].(float64))
				if h < 144 { continue }
				vc, _ := fm["vcodec"].(string)
				if vc == "" || strings.ToLower(vc) == "none" { continue }
				lbl, ok := hlMap[h]
				if !ok || seen[h] { continue }
				seen[h] = true
				fps, _ := fm["fps"].(float64)
				result.Qualities = append(result.Qualities, Quality{
					Label: lbl, Height: h, FPS: fps,
				})
			}
		}
	}()

	wg.Wait()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}

func handleInfoFull(w http.ResponseWriter, r *http.Request) {
	url := r.URL.Query().Get("url")
	if url == "" { http.Error(w, "url required", 400); return }

	cmd := exec.Command(ytdlp, "--no-playlist", "--no-warnings", "--dump-single-json", url)
	out, err := cmd.Output()
	if err != nil { http.Error(w, err.Error(), 500); return }

	var info map[string]interface{}
	if json.Unmarshal(out, &info) != nil { http.Error(w, "parse error", 500); return }

	result := VideoInfo{URL: url, Qualities: []Quality{}}
	if t, ok := info["title"].(string); ok { result.Title = t }
	if t, ok := info["thumbnail"].(string); ok { result.Thumbnail = t }
	if t, ok := info["uploader"].(string); ok { result.Uploader = t }
	if d, ok := info["duration"].(float64); ok { result.Duration = d; result.DurStr = fmtDuration(d) }
	if v, ok := info["view_count"].(float64); ok { result.ViewCount = int64(v) }

	hlMap := map[int]string{2160:"4K",1440:"1440p",1080:"1080p",720:"720p",480:"480p",360:"360p",240:"240p",144:"144p"}
	seen := map[int]bool{}
	var audioSize int64
	if fmts, ok := info["formats"].([]interface{}); ok {
		for _, f := range fmts {
			fm, _ := f.(map[string]interface{})
			if fm == nil { continue }
			vc, _ := fm["vcodec"].(string)
			if vc == "" || strings.ToLower(vc) == "none" {
				fs := int64(0)
				if v, ok := fm["filesize"].(float64); ok { fs = int64(v) }
				if v, ok := fm["filesize_approx"].(float64); ok && fs == 0 { fs = int64(v) }
				if fs > audioSize { audioSize = fs }
			}
		}
		for _, f := range fmts {
			fm, _ := f.(map[string]interface{})
			if fm == nil { continue }
			h := 0
			if v, ok := fm["height"].(float64); ok { h = int(v) }
			if h < 144 { continue }
			vc, _ := fm["vcodec"].(string)
			if vc == "" || strings.ToLower(vc) == "none" { continue }
			lbl, ok := hlMap[h]
			if !ok || seen[h] { continue }
			seen[h] = true
			var sz int64
			if v, ok := fm["filesize"].(float64); ok { sz = int64(v) + audioSize }
			fps, _ := fm["fps"].(float64)
			result.Qualities = append(result.Qualities, Quality{
				Label: lbl, Height: h, FPS: fps,
				Size: sz, SizeStr: fmtSize(sz),
			})
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}

// ── Download ──────────────────────────────────────────────────────────────────

type DownloadReq struct {
	URL           string `json:"url"`
	Quality       string `json:"quality"`
	AudioOnly     bool   `json:"audio_only"`
	ThumbnailOnly bool   `json:"thumbnail_only"`
	Subtitles     bool   `json:"subtitles"`
	Turbo         bool   `json:"turbo"`
	Task          string `json:"task"`
}

func handleDownload(w http.ResponseWriter, r *http.Request) {
	var req DownloadReq
	if json.NewDecoder(r.Body).Decode(&req) != nil {
		http.Error(w, "bad request", 400); return
	}

	saveDir, _ := settings["save_dir"].(string)
	if saveDir == "" {
		home, _ := os.UserHomeDir()
		saveDir = filepath.Join(home, "Downloads")
	}

	jid := newID()
	task := req.Task
	if task == "" {
		if req.AudioOnly { task = "audio" } else if req.ThumbnailOnly { task = "thumb" } else if req.Subtitles { task = "subs" } else { task = "video" }
	}

	job := &Job{ID: jid, URL: req.URL, Title: req.URL, Status: "pending",
		Quality: req.Quality, Task: task}
	jobsMu.Lock()
	jobs[jid] = job
	jobsMu.Unlock()

	broadcast(map[string]interface{}{"type": "job_state", "job": safeJob(job)})

	go runDownload(job, req, saveDir)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"job_id": jid, "status": "queued"})
}

func buildCmd(req DownloadReq, saveDir string) []string {
	hlMap := map[string]string{"4K":"2160","1440p":"1440","1080p":"1080","720p":"720","480p":"480","360p":"360","240p":"240","144p":"144"}

	args := []string{
		"--no-playlist", "--no-warnings",
		"-o", filepath.Join(saveDir, "%(title)s.%(ext)s"),
		"--newline",
	}

	switch {
	case req.AudioOnly:
		args = append(args, "-x", "--audio-format", "mp3")
	case req.ThumbnailOnly:
		args = append(args, "--write-thumbnail", "--skip-download", "--convert-thumbnails", "jpg")
	case req.Subtitles:
		args = append(args, "--write-subs", "--write-auto-subs", "--skip-download")
	default:
		if h, ok := hlMap[req.Quality]; ok {
			args = append(args, "-f",
				fmt.Sprintf("bestvideo[height<=%s]+bestaudio/best[height<=%s]", h, h))
		} else {
			args = append(args, "-f", "bestvideo+bestaudio/best")
		}
		args = append(args, "--merge-output-format", "mp4")
	}

	args = append(args, req.URL)
	return args
}

func runDownload(job *Job, req DownloadReq, saveDir string) {
	args := buildCmd(req, saveDir)
	cmd := exec.Command(ytdlp, args...)

	stdout, _ := cmd.StdoutPipe()
	cmd.Start()

	job.mu.Lock()
	job.proc = cmd
	job.pid  = cmd.Process.Pid
	job.Status = "downloading"
	job.mu.Unlock()

	broadcast(map[string]interface{}{"type": "status", "job_id": job.ID, "status": "downloading"})

	// Parse yt-dlp output
	scanner := bufio.NewScanner(stdout)
	for scanner.Scan() {
		line := scanner.Text()
		parseProgress(job, line)
	}

	cmd.Wait()

	job.mu.Lock()
	if job.Status == "downloading" {
		job.Status = "complete"
		job.Progress = 100
	}
	job.mu.Unlock()

	broadcast(map[string]interface{}{"type": "complete", "job_id": job.ID, "title": job.Title})
}

func parseProgress(job *Job, line string) {
	// [download]  45.2% of  234.56MiB at  3.45MiB/s ETA 00:32
	if !strings.HasPrefix(line, "[download]") { return }
	parts := strings.Fields(line)
	for i, p := range parts {
		if strings.HasSuffix(p, "%") {
			pct, err := strconv.ParseFloat(strings.TrimSuffix(p, "%"), 64)
			if err == nil {
				job.mu.Lock()
				job.Progress = pct
				if i+4 < len(parts) && parts[i+2] == "at" {
					job.Speed = parts[i+3]
					if i+5 < len(parts) { job.ETA = parts[i+5] }
				}
				job.mu.Unlock()
				broadcast(map[string]interface{}{
					"type": "progress", "job_id": job.ID,
					"progress": pct, "speed": job.Speed, "eta": job.ETA,
				})
			}
		}
	}
}

// ── Job controls ──────────────────────────────────────────────────────────────

func handlePause(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	jobsMu.RLock(); job := jobs[id]; jobsMu.RUnlock()
	if job == nil { http.Error(w, "not found", 404); return }

	job.mu.Lock()
	if job.proc != nil && job.proc.Process != nil {
		pid := job.proc.Process.Pid
		// Windows: use taskkill to suspend process tree
		exec.Command("powershell", "-NoProfile", "-NonInteractive",
			fmt.Sprintf(`$p=Get-Process -Id %d -ErrorAction SilentlyContinue; if($p){$p.Suspend()}`, pid),
		).Run()
	}
	job.Status = "paused"
	job.mu.Unlock()

	broadcast(map[string]interface{}{"type": "status", "job_id": id, "status": "paused"})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func handleResume(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	jobsMu.RLock(); job := jobs[id]; jobsMu.RUnlock()
	if job == nil { http.Error(w, "not found", 404); return }

	job.mu.Lock()
	if job.proc != nil && job.proc.Process != nil {
		pid := job.proc.Process.Pid
		// Windows: resume via PowerShell
		exec.Command("powershell", "-NoProfile", "-NonInteractive",
			fmt.Sprintf(`$p=Get-Process -Id %d -ErrorAction SilentlyContinue; if($p){$p | foreach {$_.MainWindowHandle | Out-Null}; [System.Diagnostics.Process]::GetProcessById(%d) | foreach{$_}}`, pid, pid),
		).Run()
	}
	job.Status = "downloading"
	job.mu.Unlock()

	broadcast(map[string]interface{}{"type": "status", "job_id": id, "status": "downloading"})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func handleCancel(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	jobsMu.RLock(); job := jobs[id]; jobsMu.RUnlock()
	if job == nil { http.Error(w, "not found", 404); return }

	job.mu.Lock()
	if job.proc != nil && job.proc.Process != nil {
		pid := job.proc.Process.Pid
		// Kill entire process tree on Windows
		exec.Command("taskkill", "/F", "/T", "/PID", fmt.Sprintf("%d", pid)).Run()
	}
	job.Status = "cancelled"
	job.mu.Unlock()

	broadcast(map[string]interface{}{"type": "status", "job_id": id, "status": "cancelled"})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func handleClearJob(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	jobsMu.Lock(); delete(jobs, id); jobsMu.Unlock()
	broadcast(map[string]interface{}{"type": "job_cleared", "job_id": id})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func handleGetJobs(w http.ResponseWriter, r *http.Request) {
	jobsMu.RLock(); defer jobsMu.RUnlock()
	list := []map[string]interface{}{}
	for _, j := range jobs { list = append(list, safeJob(j)) }
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{"jobs": list})
}

// ── Settings ──────────────────────────────────────────────────────────────────

func handleGetSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(settings)
}

func handleSaveSettings(w http.ResponseWriter, r *http.Request) {
	var body struct { Settings map[string]interface{} `json:"settings"` }
	if json.NewDecoder(r.Body).Decode(&body) == nil {
		for k, v := range body.Settings { settings[k] = v }
		saveSettings()
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

// ── Status ────────────────────────────────────────────────────────────────────

func handleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"ok": true, "version": "2.0.0",
		"uptime": time.Since(startTime).Seconds(),
		"runtime": runtime.GOOS,
	})
}

// ── Diagnostics ───────────────────────────────────────────────────────────────

func handleDiagnostics(w http.ResponseWriter, r *http.Request) {
	ytdlpOK := exec.Command(ytdlp,  "--version").Run() == nil
	ffmpegOK := exec.Command(ffmpeg, "-version").Run() == nil

	saveDir, _ := settings["save_dir"].(string)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"ytdlp_ok":  ytdlpOK,
		"ffmpeg_ok": ffmpegOK,
		"save_dir":  saveDir,
	})
}

// ── WebSocket ─────────────────────────────────────────────────────────────────

func handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil { return }
	defer conn.Close()

	clientMu.Lock(); clients[conn] = true; clientMu.Unlock()
	defer func() { clientMu.Lock(); delete(clients, conn); clientMu.Unlock() }()

	// Send current jobs on connect
	jobsMu.RLock()
	for _, j := range jobs {
		data, _ := json.Marshal(map[string]interface{}{"type": "job_state", "job": safeJob(j)})
		conn.WriteMessage(websocket.TextMessage, data)
	}
	jobsMu.RUnlock()

	// Keep alive
	for {
		if _, _, err := conn.ReadMessage(); err != nil { break }
	}
}

// ── CORS middleware ───────────────────────────────────────────────────────────

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin",  "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == "OPTIONS" { w.WriteHeader(200); return }
		next.ServeHTTP(w, r)
	})
}

// ── Main ──────────────────────────────────────────────────────────────────────

func main() {
	r := mux.NewRouter()

	// Info
	r.HandleFunc("/api/info/quick",  handleInfoQuick).Methods("GET")
	r.HandleFunc("/api/info/full",   handleInfoFull).Methods("GET")
	r.HandleFunc("/api/info/medium", handleInfoFull).Methods("GET") // same as full for now

	// Downloads
	r.HandleFunc("/api/download", handleDownload).Methods("POST")
	r.HandleFunc("/api/jobs",                handleGetJobs).Methods("GET")
	r.HandleFunc("/api/jobs/{id}/pause",     handlePause).Methods("POST")
	r.HandleFunc("/api/jobs/{id}/resume",    handleResume).Methods("POST")
	r.HandleFunc("/api/jobs/{id}/clear",     handleClearJob).Methods("DELETE")
	r.HandleFunc("/api/jobs/{id}",           handleCancel).Methods("DELETE")

	// Settings
	r.HandleFunc("/api/settings", handleGetSettings).Methods("GET")
	r.HandleFunc("/api/settings", handleSaveSettings).Methods("POST")

	// Status + diagnostics
	r.HandleFunc("/api/status",      handleStatus).Methods("GET")
	r.HandleFunc("/api/diagnostics", handleDiagnostics).Methods("GET")

	// WebSocket
	r.HandleFunc("/ws", handleWS)

	log.Println("Rocks D. Go server on :7433")
	log.Fatal(http.ListenAndServe("127.0.0.1:7433", cors(r)))
}
