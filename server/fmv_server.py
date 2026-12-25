"""Field Manual Vault local server (Python 3.8+, standard library only).

Serves the vault folder on 127.0.0.1 with HTTP Range support, which the map
needs to read .pmtiles archives. Manuals still open without it.

  python server/fmv_server.py                 # serve the folder above this one, open the browser
  python server/fmv_server.py --port 8642 --no-browser
  python server/fmv_server.py --root E:\\ --save-dir F:\\fmv-save\\maps

POST /api/sheets?name=<file name>.pdf  (body = PDF bytes)
  saves a printed map sheet into the maps folder and refreshes _ui/maps.js.
GET  /api/imagery                      satellite areas: size, what is here, download progress
POST /api/imagery/start?code=US|CA|..  download an area (the only thing here that uses the internet)
POST /api/imagery/stop                 pause it; starting again continues
"""
import argparse, json, mimetypes, os, posixpath, re, shutil, socket, subprocess, sys, threading, urllib.parse, webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
TYPES = {
    ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8",
    ".json": "application/json", ".pbf": "application/x-protobuf", ".pmtiles": "application/octet-stream",
    ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".pdf": "application/pdf",
    ".csv": "text/csv; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
}
RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)$")
MAX_SHEET = 200 * 2**20


class Handler(SimpleHTTPRequestHandler):
    server_version = "FMV/1"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if self.server.verbose:
            super().log_message(fmt, *args)

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower()) or mimetypes.guess_type(path)[0] or "application/octet-stream"

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    # ---------- GET / HEAD with Range ----------
    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            idx = os.path.join(path, "index.html")
            if not self.path.split("?")[0].endswith("/"):
                self.send_response(HTTPStatus.MOVED_PERMANENTLY)
                self.send_header("Location", self.path.split("?")[0] + "/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            if not os.path.isfile(idx):
                self.send_error(HTTPStatus.NOT_FOUND)
                return None
            path = idx
        if not os.path.isfile(path):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        try:
            f = open(path, "rb")
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        size = os.fstat(f.fileno()).st_size
        ctype = self.guess_type(path)
        rng = self.headers.get("Range")
        if rng:
            m = RANGE_RE.match(rng.strip())
            if not m or (m.group(1) == "" and m.group(2) == ""):
                f.close()
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            if m.group(1) == "":
                start, end = max(0, size - int(m.group(2))), size - 1
            else:
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            if start >= size or start > end:
                f.close()
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            self.send_response(HTTPStatus.PARTIAL_CONTENT)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            f.seek(start)
            self._remaining = end - start + 1
            return f
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(size))
        self.end_headers()
        self._remaining = size
        return f

    def copyfile(self, src, dst):
        left = getattr(self, "_remaining", None)
        try:
            while left is None or left > 0:
                buf = src.read(256 * 1024 if left is None else min(256 * 1024, left))
                if not buf:
                    break
                dst.write(buf)
                if left is not None:
                    left -= len(buf)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    def translate_path(self, path):
        path = urllib.parse.unquote(path.split("?", 1)[0].split("#", 1)[0])
        parts = [p for p in posixpath.normpath(path).split("/") if p and p not in (".", "..")]
        if any(":" in p or "\\" in p for p in parts):
            return os.path.join(self.server.root, "\0invalid")
        return os.path.join(self.server.root, *parts)

    # ---------- API ----------
    def do_GET(self):
        if self.path.split("?")[0] == "/api/info":
            return self._json(200, {"server": "fmv", "version": 1, "save": True})
        if self.path.split("?")[0] == "/api/imagery":
            return self._json(200, self.server.imagery.info())
        return super().do_GET()

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path not in ("/api/sheets", "/api/imagery/start", "/api/imagery/stop"):
            return self._json(404, {"error": "not found"})
        if self.headers.get("Origin") not in (None, f"http://127.0.0.1:{self.server.server_port}", f"http://localhost:{self.server.server_port}"):
            return self._json(403, {"error": "origin"})
        if u.path.startswith("/api/imagery/"):
            code = urllib.parse.parse_qs(u.query).get("code", [""])[0].upper()
            err = self.server.imagery.start(code) if u.path.endswith("start") else self.server.imagery.stop()
            return self._json(409 if err else 200, {"error": err} if err else self.server.imagery.info())
        name = urllib.parse.parse_qs(u.query).get("name", ["sheet.pdf"])[0]
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", os.path.basename(name)).strip(" .") or "sheet"
        if not name.lower().endswith(".pdf"):
            name += ".pdf"
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_SHEET:
            return self._json(400, {"error": "size"})
        data = self.rfile.read(n)
        if not data.startswith(b"%PDF"):
            return self._json(400, {"error": "not a PDF"})
        os.makedirs(self.server.save_dir, exist_ok=True)
        stem, ext = os.path.splitext(name)
        dest, i = os.path.join(self.server.save_dir, name), 2
        while os.path.exists(dest):
            dest = os.path.join(self.server.save_dir, f"{stem} ({i}){ext}")
            i += 1
        with open(dest + ".part", "wb") as f:
            f.write(data)
        os.replace(dest + ".part", dest)
        listed = refresh_sheet_list(self.server.root)
        rel = os.path.relpath(dest, self.server.root).replace(os.sep, "/")
        return self._json(200, {"saved": rel, "listed": listed})

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Imagery:
    """Runs _scripts/build_imagery.py for one area at a time and reports on it."""

    def __init__(self, root):
        self.root, self.proc, self.code, self.lock = root, None, None, threading.Lock()
        self.work = os.path.join(root, "_build", "work")
        self.status = os.path.join(self.work, "imagery-job.json")
        self.script = os.path.join(root, "_scripts", "build_imagery.py")

    def _read(self, path):
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}

    def running(self):
        return self.proc is not None and self.proc.poll() is None

    def info(self):
        areas = self._read(os.path.join(self.root, "_scripts", "regions", "imagery-areas.json"))
        avg = self._read(os.path.join(self.work, "imagery-avg.json"))
        out = []
        for code, a in areas.items():
            f = os.path.join(self.root, "tiles", f"imagery-{code.lower()}.pmtiles")
            have = os.path.isfile(f)
            part = os.path.isfile(os.path.join(self.work, f"imagery-{code.lower()}.mbtiles"))
            out.append({"code": code, "name": a["name"], "state": "ready" if have else "partial" if part else "none",
                        "bytes": os.path.getsize(f) if have else a["tiles"] * avg.get("us" if code == "US" else "state", 15000)})
        job = self._read(self.status) if self.code else None
        if self.code:
            job = job or {"code": self.code, "phase": "listing"}
            job["running"] = self.running()
            if not job["running"] and self.proc.returncode and job.get("phase") != "failed":
                job.update(phase="failed", error="The download stopped unexpectedly. Start it again to continue.")
        return {"areas": out, "job": job, "free": shutil.disk_usage(self.root).free}

    def start(self, code):
        with self.lock:
            if self.running():
                return "Another area is downloading. Pause it first."
            if code not in self._read(os.path.join(self.root, "_scripts", "regions", "imagery-areas.json")):
                return "Unknown area."
            try:
                os.makedirs(self.work, exist_ok=True)
                if os.path.exists(self.status):
                    os.remove(self.status)
                log = open(os.path.join(self.work, "imagery.log"), "a", encoding="utf-8")
                with log:
                    self.proc = subprocess.Popen([sys.executable, self.script, code, "--status", self.status], cwd=self.root,
                                                 stdin=subprocess.DEVNULL, stdout=log, stderr=log)
            except OSError as e:
                return f"Could not start the download here ({e.strerror}). Is this drive read-only?"
            self.code = code
        return None

    def stop(self):
        with self.lock:
            if self.running():
                self.proc.terminate()
                self.proc.wait(20)
            self.code = None
        return None


def refresh_sheet_list(root):
    script = os.path.join(root, "_scripts", "build_maps.py")
    if not os.path.isfile(script):
        return False
    try:
        subprocess.run([sys.executable, "-I", script, root], check=True, capture_output=True, timeout=60)
        return True
    except Exception:
        return False


def free_port(preferred):
    for p in [preferred] + list(range(preferred + 1, preferred + 20)):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return 0


def main():
    ap = argparse.ArgumentParser(description="Field Manual Vault local server")
    ap.add_argument("--root", default=os.path.dirname(HERE), help="vault folder (default: the folder above server/)")
    ap.add_argument("--port", type=int, default=8642)
    ap.add_argument("--save-dir", help="where printed sheets are saved (default: <root>/maps)")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--verbose", action="store_true")
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    if not os.path.isfile(os.path.join(root, "index.html")):
        sys.exit(f"No index.html in {root}")
    port = free_port(a.port)
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    srv.root, srv.verbose = root, a.verbose
    srv.imagery = Imagery(root)
    srv.save_dir = os.path.abspath(a.save_dir) if a.save_dir else os.path.join(root, "maps")
    url = f"http://127.0.0.1:{srv.server_port}/"
    print(f"Field Manual Vault is running at {url}")
    print("Leave this window open while you use the vault. Close it (or press Ctrl+C) to stop.")
    if not a.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.imagery.stop()


if __name__ == "__main__":
    main()
