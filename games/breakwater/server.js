// Tiny zero-dependency static server:  node server.js [port]
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { exec, spawn } = require('child_process');
const root = __dirname;
let port = +(process.argv[2] || process.env.PORT || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

// Windows gives browsers the power-saving graphics chip on laptops that have two, and a page cannot ask for the other one. A command line can,
// but only for a fresh browser process, so the game gets a window and a small browser profile of its own.
function openGame(url) {
  const plain = () => exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
  if (process.platform !== 'win32' || process.argv.includes('--plain') || !process.env.LOCALAPPDATA) return plain();
  const E = process.env, exe = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap(p => [E['ProgramFiles(x86)'], E.ProgramFiles, E.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, p))).find(f => fs.existsSync(f));
  if (!exe) return plain();
  const c = spawn(exe, ['--app=' + url + '?fast', '--user-data-dir=' + path.join(E.LOCALAPPDATA, 'BreakwaterGame'), '--force_high_performance_gpu', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--start-maximized'], { detached: true, stdio: 'ignore' });
  c.on('error', plain); c.unref();
}

const srv = http.createServer((req, res) => {
  let name;
  try { name = path.basename(decodeURIComponent(req.url.split('?')[0])) || 'index.html'; } catch (e) { res.writeHead(400); return res.end(); }
  fs.readFile(path.join(root, name), (err, data) => { // flat project: only files next to this script are served
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});
srv.on('error', e => { if (e.code === 'EADDRINUSE' && port < 8100) { port++; srv.listen(port, '127.0.0.1'); } else throw e; });
srv.on('listening', () => {
  const url = `http://localhost:${port}/`;
  console.log(`BREAKWATER is running at ${url}  (Ctrl+C to stop)`);
  if (!process.argv.includes('--no-open')) openGame(url);
});
srv.listen(port, '127.0.0.1');
