import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { asegurarFresco, comprobar, diagnostico, resumen } from './feed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(req, res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && body.length > 1024) {
    res.setHeader('Content-Encoding', 'gzip');
    res.writeHead(code);
    res.end(zlib.gzipSync(body));
  } else {
    res.writeHead(code);
    res.end(body);
  }
}

function readBody(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Petición demasiado grande'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    const st = await stat(file);
    if (st.isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(PUBLIC, 'index.html'); // SPA fallback
  }
  try {
    const data = await readFile(file);
    const ext = path.extname(file);
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    const noCache = ext === '.html' || file.endsWith('sw.js') || file.endsWith('config.js');
    res.setHeader('Cache-Control', noCache ? 'no-cache' : 'public, max-age=3600');
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && /text|javascript|json|svg|manifest/.test(MIME[ext] || '')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.writeHead(200);
      return res.end(zlib.gzipSync(data));
    }
    res.writeHead(200);
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('No encontrado');
  }
}

// ---------- Descarga del APK (GitHub Releases) ----------
const REPO = process.env.GITHUB_REPO || 'casado1994/loteria-navidad-wallet';
const APK_RESPALDO = `https://github.com/${REPO}/releases/download/apk-latest/MisDecimos-Navidad-2026.apk`;
let cacheApk = { url: null, version: null, final: false, t: 0 };

async function ultimaApk() {
  if (cacheApk.url && Date.now() - cacheApk.t < 10 * 60000) return cacheApk;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'mis-decimos' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rels = (await r.json()).filter((x) => !x.draft);
    const conApk = (x) => (x.assets || []).find((a) => a.name.endsWith('.apk'));
    const elegida = rels.find((x) => !x.prerelease && conApk(x)) || rels.find(conApk);
    if (elegida) {
      cacheApk = { url: conApk(elegida).browser_download_url, version: elegida.tag_name, final: !elegida.prerelease, t: Date.now() };
      return cacheApk;
    }
  } catch (e) {
    console.error('GitHub releases:', e.message);
  }
  return { url: APK_RESPALDO, version: 'apk-latest', final: false, t: 0 };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { pathname, searchParams } = url;
  const demo = searchParams.get('demo') === '1';
  try {
    if (pathname === '/descargar' || pathname === '/descargar/android') {
      const a = await ultimaApk();
      res.writeHead(302, { Location: a.url, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (pathname.startsWith('/api/')) {
      cors(res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      if (pathname === '/api/diag') {
        await asegurarFresco(true);
        return sendJson(req, res, 200, { ...resumen(false), diagnostico: await diagnostico() });
      }
      if (pathname === '/api/apk') {
        const a = await ultimaApk();
        return sendJson(req, res, 200, { url: a.url, version: a.version, final: a.final, descargar: '/descargar' });
      }
      if (pathname === '/api/salud') return sendJson(req, res, 200, { ok: true, hora: new Date().toISOString() });

      if (pathname === '/api/estado') {
        if (!demo) await asegurarFresco(searchParams.get('force') === '1');
        return sendJson(req, res, 200, resumen(demo));
      }

      if (pathname === '/api/comprobar') {
        let numeros = [];
        if (req.method === 'POST') {
          const body = JSON.parse((await readBody(req)) || '{}');
          numeros = Array.isArray(body.numeros) ? body.numeros : [];
        } else {
          numeros = (searchParams.get('n') || '').split(',');
        }
        numeros = numeros.map((x) => String(x).trim()).filter((x) => /^\d{1,5}$/.test(x));
        if (!demo) await asegurarFresco();
        const resultados = await comprobar(numeros, demo);
        return sendJson(req, res, 200, { ...resumen(demo), comprobados: resultados });
      }
      return sendJson(req, res, 404, { error: 'Ruta no encontrada' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    return serveStatic(req, res, pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(req, res, 500, { error: 'Error interno' });
  }
});

server.listen(PORT, () => {
  console.log(`Lotería de Navidad Wallet escuchando en :${PORT}`);
  asegurarFresco(true).catch(() => {});
});
