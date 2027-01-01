import fs from 'node:fs';
import path from 'node:path';
import {
  buildNotFoundPageHtml,
  injectPrerenderedRouteHtml,
  PUBLIC_PRERENDER_ROUTES,
} from '../src/seo/prerenderPages';
import { buildSitemapXml, injectRouteSeoIntoHtml } from '../src/utils/seoConfig';

const distDir = path.resolve(process.cwd(), 'dist');
const distIndexPath = path.join(distDir, 'index.html');

if (!fs.existsSync(distIndexPath)) {
  console.error('[prerender] dist/index.html not found. Run vite build first.');
  process.exit(1);
}

const baseTemplate = fs.readFileSync(distIndexPath, 'utf-8');

// Preserve the clean SPA splash shell for authenticated routes (/pos, /app) on Express & static edge hosts
const appShellHtml = injectRouteSeoIntoHtml(baseTemplate, '/pos', false);
fs.writeFileSync(path.join(distDir, 'app-shell.html'), appShellHtml, 'utf-8');

const posDir = path.join(distDir, 'pos');
fs.mkdirSync(posDir, { recursive: true });
fs.writeFileSync(path.join(posDir, 'index.html'), appShellHtml, 'utf-8');

// Emit branded real 404.html so static edge hosts return HTTP 404 instead of soft-404 200
fs.writeFileSync(path.join(distDir, '404.html'), buildNotFoundPageHtml(), 'utf-8');

// Emit single-source sitemap.xml into dist/ (prevents stale static dates)
const sitemapXml = buildSitemapXml();
fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');

// Emit production-ready prerendered HTML files for every public SEO route
for (const route of PUBLIC_PRERENDER_ROUTES) {
  const renderedHtml = injectPrerenderedRouteHtml(baseTemplate, route, true);
  if (route === '/') {
    fs.writeFileSync(distIndexPath, renderedHtml, 'utf-8');
    console.log('[prerender] wrote dist/index.html (/)');
  } else {
    const routeDir = path.join(distDir, route.replace(/^\/+/, ''));
    fs.mkdirSync(routeDir, { recursive: true });
    fs.writeFileSync(path.join(routeDir, 'index.html'), renderedHtml, 'utf-8');
    console.log(`[prerender] wrote dist${route}/index.html (${route})`);
  }
}

console.log(
  `[prerender] completed ${PUBLIC_PRERENDER_ROUTES.length} public routes + dist/sitemap.xml + dist/404.html + dist/pos/index.html + dist/app-shell.html`
);
