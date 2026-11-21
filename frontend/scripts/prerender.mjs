#!/usr/bin/env node
/**
 * Post-build: give every public route its own static HTML shell with a
 * self-referencing canonical, unique title/description and matching OG tags.
 *
 * Why: Genjutsu is a client-rendered SPA. All routes ship the same index.html,
 * so a crawler that does not execute JS sees the homepage canonical on every
 * subpage. Vercel serves real files before the SPA rewrite, so
 * dist/<route>/index.html is what those crawlers get.
 *
 * Run after the client build and the SSR manifest build:
 *   vite build && vite build --config vite.seo.config.ts && node scripts/prerender.mjs
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const seoDir = join(root, "dist-seo");

const { SITE, MODES, PLANS, FREE_TRIAL, TOPICS } = await import(
  pathToFileURL(join(seoDir, "seo-manifest.js")).href
);

const base = await readFile(join(dist, "index.html"), "utf8");

const esc = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function replace(html, pattern, replacement, label) {
  if (!pattern.test(html)) throw new Error(`[prerender] pattern not found: ${label}`);
  return html.replace(pattern, () => replacement);
}

const FALLBACK_PAGES = [
  ...MODES.map((mode) => ({ path: `/${mode.id}`, label: mode.name })),
  ...TOPICS.map((topic) => ({ path: `/${topic.slug}`, label: topic.nav })),
  { path: "/pricing", label: "Pricing" },
  { path: "/privacy", label: "Privacy Policy" },
  { path: "/terms", label: "Terms of Service" },
];

function buildFallback({ title, description, path }) {
  const heading = path === "/" ? "Genjutsu AI Video Generator" : title;
  const mode = MODES.find((m) => `/${m.id}` === path);
  const topic = TOPICS.find((t) => `/${t.slug}` === path);
  const links = FALLBACK_PAGES.filter((page) => page.path !== path)
    .map((page) => `<li><a href="${esc(page.path)}">${esc(page.label)}</a></li>`)
    .join("\n            ");

  let detail = "";
  if (mode) {
    detail = `<h2>How ${esc(mode.name)} works</h2>
        <p>${esc(mode.tagline)}. ${esc(mode.description)}</p>
        <ol>
          <li>Upload a 2–15 second clip with a steady camera.</li>
          <li>Add a reference photo, a style reference, or a one-line prompt.</li>
          <li>Generate, then drag the before/after slider to check the result.</li>
          <li>Download the MP4 at 480p, 720p or 1080p.</li>
        </ol>
        <p>New accounts get one free ${FREE_TRIAL.seconds}-second ${FREE_TRIAL.resolution} clip. Plans start at $${PLANS[0].monthly}/month, with one per-second rate for every mode.</p>
        <h2>FAQ</h2>
        <h3>How long can the source clip be?</h3>
        <p>${mode.minSeconds}–${mode.maxSeconds} seconds, with a steady camera and the subject clearly visible.</p>
        <h3>What stays the same?</h3>
        <p>The original motion, camera path and timing stay as filmed. ${esc(mode.description)}</p>
        <h3>Is there a free trial?</h3>
        <p>Yes — new accounts get one free ${FREE_TRIAL.seconds}-second ${FREE_TRIAL.resolution} clip before paying.</p>`;
  } else if (topic) {
    detail = `<p>${esc(topic.intro)}</p>` + topic.sections.map((section) => {
      const body = (section.body || []).map((p) => `<p>${esc(p)}</p>`).join("");
      const list = section.list ? `<ul>${section.list.map((li) => `<li>${esc(li)}</li>`).join("")}</ul>` : "";
      const table = section.table
        ? `<table><thead><tr>${section.table.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
        : "";
      return `<h2>${esc(section.h2)}</h2>${body}${list}${table}`;
    }).join("") + `<h2>FAQ</h2>` + topic.faqs.map((faq) => `<h3>${esc(faq.q)}</h3><p>${esc(faq.a)}</p>`).join("");
  } else if (path === "/pricing") {
    detail = `<p>All seven modes use one per-second credit rate. New accounts get one free ${FREE_TRIAL.seconds}-second ${FREE_TRIAL.resolution} clip; paid plans start at $${PLANS[0].monthly}/month and yearly billing is 20% off.</p>`;
  } else if (path === "/privacy") {
    detail = `<p>This policy explains what ${esc(SITE.name)} collects when you upload a clip or photo, how generation data is processed, how long it is kept, and how to request deletion.</p>`;
  } else if (path === "/terms") {
    detail = `<p>These terms cover account registration, credits and billing, acceptable use of uploaded media, ownership of generated videos, and cancellation or refund rules.</p>`;
  }

  return `<div id="prerender-skeleton">
      <main>
        <h1>${esc(heading)}</h1>
        <p>${esc(description)}</p>
        ${detail}
        <nav aria-label="Genjutsu AI pages">
          <ul>
            ${links}
          </ul>
        </nav>
      </main>
      </div>`;
}

const ROUTES = [
  ...MODES.map((mode) => ({
    path: `/${mode.id}`,
    title: mode.seoTitle,
    description: mode.seoDescription,
  })),
  ...TOPICS.map((topic) => ({
    path: `/${topic.slug}`,
    title: topic.title,
    description: topic.description,
  })),
  {
    path: "/pricing",
    title: `Genjutsu AI Pricing — Plans from $${PLANS[0].monthly}/mo | ${SITE.name}`,
    description: `Genjutsu AI pricing: plans from $${PLANS[0].monthly}/month for all seven video modes — motion transfer, swaps and restyle. HD included, 20% off yearly.`,
  },
  {
    path: "/privacy",
    title: `Privacy Policy — ${SITE.name}`,
    description: `How ${SITE.name} collects, uses and protects your data when you create videos and photos, and the rights you have over it.`,
  },
  {
    path: "/terms",
    title: `Terms of Service — ${SITE.name}`,
    description: `The terms that govern your use of ${SITE.name}, including accounts, credits, acceptable use and ownership of your content.`,
  },
];

const ORGANIZATION_ID = `${SITE.url}/#organization`;
const WEBSITE_ID = `${SITE.url}/#website`;

function buildJsonLd({ title, description, path }) {
  const canonical = `${SITE.url}${path}`;
  const mode = MODES.find((m) => `/${m.id}` === path);
  const topic = TOPICS.find((t) => `/${t.slug}` === path);
  const pageName = mode
    ? mode.name
    : topic
      ? topic.nav
      : path === "/pricing"
        ? "Pricing"
        : path === "/privacy"
          ? "Privacy Policy"
          : "Terms of Service";

  const graph = [
    {
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: SITE.name,
      url: `${SITE.url}/`,
      logo: `${SITE.url}/icon-512.png`,
      email: SITE.supportEmail,
    },
    {
      "@type": "WebSite",
      "@id": WEBSITE_ID,
      url: `${SITE.url}/`,
      name: SITE.name,
      inLanguage: "en",
      publisher: { "@id": ORGANIZATION_ID },
    },
    {
      "@type": "WebPage",
      "@id": `${canonical}#webpage`,
      url: canonical,
      name: title,
      description,
      isPartOf: { "@id": WEBSITE_ID },
      breadcrumb: { "@id": `${canonical}#breadcrumb` },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${canonical}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE.name, item: `${SITE.url}/` },
        ...(path === "/"
          ? []
          : [{ "@type": "ListItem", position: 2, name: pageName, item: canonical }]),
      ],
    },
  ];

  if (mode) {
    graph.push({
      "@type": ["SoftwareApplication", "Product"],
      "@id": `${canonical}#app`,
      name: `${SITE.name} ${mode.name}`,
      description,
      url: canonical,
      image: mode.example.poster,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web",
      brand: { "@type": "Brand", name: SITE.name },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Free trial clip for new accounts",
      },
      publisher: { "@id": ORGANIZATION_ID },
      isPartOf: { "@id": WEBSITE_ID },
    });
    graph.push({
      "@type": "Article",
      "@id": `${canonical}#article`,
      headline: title,
      description,
      image: mode.example.poster,
      datePublished: "2026-10-01",
      dateModified: "2026-11-20",
      author: { "@id": ORGANIZATION_ID },
      publisher: { "@id": ORGANIZATION_ID },
      mainEntityOfPage: { "@id": `${canonical}#webpage` },
      articleSection: mode.name,
    });
  } else if (topic) {
    graph.push({
      "@type": "Article",
      "@id": `${canonical}#article`,
      headline: topic.h1,
      description,
      image: SITE.ogImage,
      datePublished: "2026-10-14",
      dateModified: "2026-11-20",
      author: { "@id": ORGANIZATION_ID },
      publisher: { "@id": ORGANIZATION_ID },
      mainEntityOfPage: { "@id": `${canonical}#webpage` },
      articleSection: topic.eyebrow,
    });
    graph.push({
      "@type": "FAQPage",
      "@id": `${canonical}#faq`,
      mainEntity: topic.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.q,
        acceptedAnswer: { "@type": "Answer", text: faq.a },
      })),
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

function shell({ title, description, path }) {
  const canonical = `${SITE.url}${path}`;
  const jsonLd = buildJsonLd({ title, description, path });

  let html = base;
  html = replace(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`, "title");
  html = replace(
    html,
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta name="description" data-rh="true" content="${esc(description)}" />`,
    "description",
  );
  html = replace(
    html,
    /<link rel="canonical"[^>]*\/>/,
    `<link rel="canonical" data-rh="true" href="${esc(canonical)}" />`,
    "canonical",
  );
  html = replace(
    html,
    /<meta property="og:url"[^>]*\/>/,
    `<meta property="og:url" data-rh="true" content="${esc(canonical)}" />`,
    "og:url",
  );
  html = replace(
    html,
    /<meta property="og:title"[^>]*\/>/,
    `<meta property="og:title" data-rh="true" content="${esc(title)}" />`,
    "og:title",
  );
  html = replace(
    html,
    /<meta property="og:description"[^>]*\/>/,
    `<meta property="og:description" data-rh="true" content="${esc(description)}" />`,
    "og:description",
  );
  html = replace(
    html,
    /<meta name="twitter:title"[^>]*\/>/,
    `<meta name="twitter:title" data-rh="true" content="${esc(title)}" />`,
    "twitter:title",
  );
  html = replace(
    html,
    /<meta name="twitter:description"[^>]*\/>/,
    `<meta name="twitter:description" data-rh="true" content="${esc(description)}" />`,
    "twitter:description",
  );
  html = replace(
    html,
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    `<script type="application/ld+json" data-rh="true">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`,
    "json-ld",
  );
  const fallbackPattern = /<!--prerender-skeleton-->[\s\S]*?<!--\/prerender-skeleton-->/;
  if (!fallbackPattern.test(html)) throw new Error("[prerender] pattern not found: prerender-skeleton markers");
  html = html.replace(
    fallbackPattern,
    () => `<!--prerender-skeleton-->\n      ${buildFallback({ title, description, path })}\n      <!--/prerender-skeleton-->`,
  );
  return html;
}

for (const route of ROUTES) {
  const out = join(dist, route.path.replace(/^\//, ""), "index.html");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, shell(route), "utf8");
}

await rm(seoDir, { recursive: true, force: true });
console.log(`[prerender] generated ${ROUTES.length} route shells`);
