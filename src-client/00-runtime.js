// Shared helpers, theme-token CSS and SVG icons (concatenated into client.js).

const h = React.createElement;
const { useState, useEffect, useMemo, useRef, useCallback } = React;

const PA_CSS = `
.pa-root { --pa-blue: var(--dsw-alias-link, var(--dsw-alias-state-business-primary, #4176e6)); --pa-blue-fill: var(--dsw-alias-button-info-fill, #4176e6); --pa-blue-fill-hover: var(--dsw-alias-button-info-hover, #4d93f8); --pa-blue-soft: color-mix(in srgb, var(--pa-blue) 10%, var(--dsw-alias-bg-base, #ffffff)); --pa-blue-soft-hover: color-mix(in srgb, var(--pa-blue) 16%, var(--dsw-alias-bg-base, #ffffff)); --pa-blue-border: color-mix(in srgb, var(--pa-blue) 40%, transparent); --pa-blue-ring: color-mix(in srgb, var(--pa-blue) 26%, transparent); height: 100%; width: 100%; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base, #ffffff); color: var(--dsw-alias-label-primary, #1f2328); font-family: inherit; font-size: 13px; overflow: hidden; }
.pa-topbar { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.18)); flex-wrap: wrap; background: var(--dsw-alias-bg-layer-1, rgba(127,127,127,0.04)); flex-shrink: 0; position: relative; z-index: 30; }
.pa-brand { display: flex; align-items: center; gap: 8px; font-weight: 650; font-size: 14px; margin-right: 4px; white-space: nowrap; }
.pa-badge { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 999px; font-size: 11px; line-height: 17px; font-weight: 500; background: color-mix(in srgb, var(--pa-blue) 7%, var(--dsw-alias-bg-base, #ffffff)); color: var(--dsw-alias-label-secondary, #666); white-space: nowrap; }
.pa-badge-brand { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-badge-ai { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-badge-warn { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-badge-ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 15%, transparent); color: var(--dsw-alias-state-success-primary, #16a34a); }
.pa-badge-err { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 15%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.pa-btn { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.28)); background: var(--dsw-alias-bg-base, transparent); color: var(--dsw-alias-label-primary, inherit); border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; line-height: 20px; white-space: nowrap; font-family: inherit; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.pa-btn:hover:not(:disabled) { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); color: var(--pa-blue); }
.pa-btn:active:not(:disabled) { background: var(--pa-blue-soft-hover); }
.pa-btn:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: 1px; }
.pa-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.pa-btn-primary { background: var(--pa-blue-fill); border-color: var(--pa-blue-fill); color: var(--dsw-alias-label-on-color, #fff); font-weight: 550; }
.pa-btn-primary:hover:not(:disabled) { background: var(--pa-blue-fill-hover); border-color: var(--pa-blue-fill-hover); color: var(--dsw-alias-label-on-color, #fff); }
.pa-btn-primary:active:not(:disabled) { background: var(--pa-blue-fill); }
.pa-btn-active { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); color: var(--pa-blue); }
.pa-btn-ghost { border-color: transparent; background: transparent; }
.pa-input, .pa-select, .pa-textarea { background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-primary, inherit); border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.28)); border-radius: 6px; padding: 4px 8px; font-size: 12px; font-family: inherit; outline: none; line-height: 20px; }
.pa-input:focus, .pa-select:focus, .pa-textarea:focus { border-color: var(--pa-blue); box-shadow: 0 0 0 2px var(--pa-blue-ring); }
.pa-tabs { display: flex; align-items: center; gap: 2px; padding: 0 14px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.18)); flex-shrink: 0; background: var(--dsw-alias-bg-base); overflow-x: auto; }
.pa-tab { border: none; background: transparent; color: var(--dsw-alias-label-secondary, #666); padding: 9px 13px; font-size: 12.5px; cursor: pointer; border-bottom: 2px solid transparent; font-family: inherit; font-weight: 500; }
.pa-tab:hover { color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-tab:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: -2px; }
.pa-tab-active { color: var(--pa-blue); border-bottom-color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-progress-wrap { padding: 8px 16px; background: var(--pa-blue-soft); border-bottom: 1px solid var(--dsw-alias-border-l1); flex-shrink: 0; }
.pa-progress-bar { height: 5px; border-radius: 99px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; margin-top: 6px; }
.pa-progress-fill { height: 100%; background: var(--pa-blue-fill); border-radius: 99px; transition: width .25s ease; }
.pa-body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
.pa-sidebar { width: 264px; flex-shrink: 0; border-right: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; background: var(--dsw-alias-bg-layer-1); min-height: 0; }
.pa-sidebar-list { flex: 1; overflow-y: auto; padding: 6px 8px 20px; }
.pa-group-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--dsw-alias-label-secondary); padding: 10px 8px 5px; display: flex; justify-content: space-between; align-items: center; }
.pa-page-item { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; border: none; background: transparent; color: var(--dsw-alias-label-primary); padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: 12.5px; line-height: 20px; font-family: inherit; }
.pa-page-item:hover { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-page-item:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: -2px; }
.pa-page-active { background: var(--pa-blue-soft) !important; color: var(--pa-blue) !important; font-weight: 550; }
.pa-page-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pa-article-wrap { flex: 1; min-width: 0; display: flex; overflow: hidden; }
.pa-article { flex: 1; overflow-y: auto; padding: 20px 34px 70px; min-width: 0; }
.pa-toc { width: 210px; flex-shrink: 0; overflow-y: auto; border-left: 1px solid var(--dsw-alias-border-l1); padding: 18px 12px; font-size: 12px; }
.pa-toc a, .pa-toc-link { display: block; color: var(--dsw-alias-label-secondary); text-decoration: none; padding: 3px 6px; border-radius: 4px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pa-toc-link:hover { color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-toc-link-active { color: var(--pa-blue) !important; background: var(--pa-blue-soft); font-weight: 600; }
.pa-doc h2, .pa-doc h3 { scroll-margin-top: 14px; }
.pa-breadcrumb { display: flex; align-items: center; gap: 3px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; white-space: nowrap; }
.pa-breadcrumb-item { border: none; background: transparent; padding: 0; font: inherit; color: var(--dsw-alias-label-secondary); cursor: default; overflow: hidden; text-overflow: ellipsis; max-width: 180px; }
button.pa-breadcrumb-item { cursor: pointer; }
button.pa-breadcrumb-item:hover { color: var(--pa-blue); text-decoration: underline; }
.pa-breadcrumb-sep { opacity: .55; flex-shrink: 0; }
.pa-sidebar-filter { padding: 10px 10px 6px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.pa-sidebar-filter-row { display: flex; align-items: center; gap: 4px; }
.pa-sidebar-count { margin-top: 6px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.pa-side-section { margin-bottom: 10px; }
.pa-side-hint { padding: 12px 8px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.pa-side-hint-error { color: var(--dsw-alias-state-error-primary, #dc2626); }
.pa-side-result { display: flex; flex-direction: column; gap: 3px; width: 100%; text-align: left; border: none; background: transparent; color: var(--dsw-alias-label-primary); padding: 6px 8px; border-radius: 6px; cursor: pointer; font-family: inherit; font-size: 12px; }
.pa-side-result:hover { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-side-result:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: -2px; }
.pa-side-result-active { background: var(--pa-blue-soft); color: var(--pa-blue); }
.pa-side-result-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
.pa-side-result-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.pa-side-result-line { flex-shrink: 0; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.pa-side-result-snippet { font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.pa-side-result:hover .pa-side-result-snippet, .pa-side-result:hover .pa-side-result-line, .pa-side-result-active .pa-side-result-snippet, .pa-side-result-active .pa-side-result-line { color: var(--pa-blue); }
.pa-side-all { width: 100%; justify-content: center; white-space: normal; line-height: 1.5; margin-top: 4px; }
.pa-icon-btn { padding: 2px 7px; font-size: 13px; line-height: 18px; }
.pa-search-input { padding-right: 56px; }
.pa-search-clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; width: 22px; height: 22px; border-radius: 50%; font-size: 15px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.pa-search-clear:hover { color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-kbd { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); font-size: 10px; line-height: 1; padding: 3px 5px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); pointer-events: none; opacity: .75; }
.pa-progress-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.pa-doc h1 { font-size: 23px; line-height: 1.35; margin: 0 0 14px; padding-bottom: 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-weight: 700; }
.pa-doc h2 { font-size: 17px; line-height: 1.4; margin: 26px 0 10px; font-weight: 650; }
.pa-doc h3 { font-size: 14.5px; line-height: 1.4; margin: 20px 0 8px; font-weight: 620; }
.pa-doc h4 { font-size: 13px; margin: 14px 0 6px; font-weight: 600; }
.pa-doc p { line-height: 1.75; margin: 8px 0; }
.pa-doc ul, .pa-doc ol { margin: 6px 0 12px; padding-left: 22px; line-height: 1.7; }
.pa-doc li { margin: 3px 0; }
.pa-doc blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3px solid var(--pa-blue); background: var(--pa-blue-soft); border-radius: 0 6px 6px 0; color: var(--dsw-alias-label-secondary); }
.pa-doc hr { border: none; border-top: 1px solid var(--dsw-alias-border-l1); margin: 20px 0; }
.pa-table-wrap { overflow-x: auto; margin: 10px 0 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.pa-doc table { width: 100%; border-collapse: collapse; font-size: 12px; }
.pa-doc th { text-align: left; font-weight: 600; background: var(--dsw-alias-bg-layer-1); padding: 8px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
.pa-doc td { padding: 7px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: top; line-height: 1.6; }
.pa-doc tr:last-child td { border-bottom: none; }
.pa-doc tr:hover td { background: var(--pa-blue-soft); }
.pa-code-inline { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.12)); padding: 1px 5px; border-radius: 4px; word-break: break-all; }
.pa-cite { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; background: var(--pa-blue-soft); color: var(--pa-blue); border: 1px solid var(--pa-blue-border); padding: 0 5px; border-radius: 4px; cursor: pointer; word-break: break-all; text-align: left; line-height: 19px; }
.pa-cite:hover { background: var(--pa-blue-soft-hover); }
.pa-link { color: var(--pa-blue); cursor: pointer; text-decoration: none; background: transparent; border: none; padding: 0; font: inherit; }
.pa-link:hover { text-decoration: underline; }
.pa-codeblock { margin: 10px 0 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.pa-codeblock-head { display: flex; justify-content: space-between; align-items: center; padding: 5px 11px; font-size: 11px; color: var(--dsw-alias-label-secondary); border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); }
.pa-codeblock pre { margin: 0; padding: 12px 14px; overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.6; }
.pa-mermaid { margin: 12px 0 18px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); overflow: hidden; }
.pa-mermaid-bar { display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.pa-mermaid-canvas { overflow: auto; padding: 12px; }
.pa-mermaid-bar { flex-wrap: wrap; gap: 6px; }
.pa-mermaid-title { flex-shrink: 0; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.pa-mermaid-hint { flex: 1 1 150px; min-width: 0; text-align: center; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pa-mermaid-tools { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.pa-mermaid-tool { padding: 1px 7px; font-size: 11px; }
.pa-mermaid-preview-mask { position: fixed; inset: 0; z-index: 2200; background: rgba(0,0,0,0.42); display: flex; align-items: center; justify-content: center; padding: 24px; }
.pa-mermaid-preview { width: min(1500px, 94vw); height: min(90vh, 1000px); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; box-shadow: 0 22px 70px rgba(0,0,0,0.3); display: flex; flex-direction: column; overflow: hidden; }
.pa-mermaid-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); flex-wrap: wrap; flex-shrink: 0; }
.pa-mermaid-preview-canvas { flex: 1; min-height: 0; overflow: auto; padding: 18px; background: var(--dsw-alias-bg-base); }
.pa-mermaid-body { display: flex; align-items: stretch; min-height: 0; }
.pa-mermaid-body > .pa-mermaid-canvas { flex: 1; min-width: 0; }
.pa-mermaid-preview-body { flex: 1; min-height: 0; min-width: 0; }
.pa-mermaid-detail { width: 320px; flex-shrink: 0; box-sizing: border-box; border-left: 1px solid var(--dsw-alias-border-l1); padding: 14px; background: var(--dsw-alias-bg-layer-1); overflow-y: auto; max-height: 640px; font-size: 12px; }
.pa-mermaid-preview-body .pa-mermaid-detail { max-height: none; height: 100%; }
.pa-mermaid-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.pa-mermaid-detail-title { font-weight: 650; font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; }
.pa-mermaid-detail-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.pa-mermaid-detail-summary { font-size: 12px; line-height: 1.7; margin: 10px 0; color: var(--dsw-alias-label-primary); white-space: pre-wrap; }
.pa-mermaid-detail-actions { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.pa-mermaid-detail-section { margin-top: 10px; }
.pa-mermaid-detail-file { width: 100%; font-size: 11.5px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pa-mermaid-detail-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.pa-mermaid-detail-hint { font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); margin-top: 8px; }
@media (max-width: 1100px) { .pa-mermaid-body:not(.pa-mermaid-preview-body) { flex-direction: column; } .pa-mermaid-body:not(.pa-mermaid-preview-body) .pa-mermaid-detail { width: auto; border-left: none; border-top: 1px solid var(--dsw-alias-border-l1); max-height: 320px; } }
.pa-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 32px; text-align: center; color: var(--dsw-alias-label-secondary); }
.pa-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px 16px; }
.pa-search-wrap { position: relative; flex: 1; min-width: 180px; max-width: 360px; }
.pa-search-page { flex: 1; overflow-y: auto; padding: 24px 28px 44px; }
.pa-search-page-inner { max-width: 1040px; margin: 0 auto; }
.pa-search-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 18px; }
.pa-search-head h2 { margin: 0 0 5px; font-size: 20px; line-height: 1.35; font-weight: 650; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.pa-search-meta { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.pa-search-group { margin-bottom: 18px; }
.pa-search-group-title { font-size: 11.5px; font-weight: 650; letter-spacing: 0.04em; color: var(--dsw-alias-label-secondary); padding: 0 2px 6px; }
.pa-search-result { display: flex; flex-direction: column; align-items: stretch; gap: 3px; width: 100%; text-align: left; border: 1px solid transparent; border-bottom-color: var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); padding: 10px 12px; border-radius: 8px; cursor: pointer; font-family: inherit; font-size: 13px; line-height: 1.5; }
.pa-search-result:hover { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); color: var(--pa-blue); }
.pa-search-result:hover .pa-search-result-go, .pa-search-result:hover .pa-search-result-sub { color: var(--pa-blue); }
.pa-search-result:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: -2px; }
.pa-search-row-active { background: var(--pa-blue-soft) !important; border-color: var(--pa-blue-border) !important; }
.pa-search-row-active .pa-search-result-label, .pa-search-row-active .pa-search-result-go, .pa-search-row-active .pa-search-result-sub { color: var(--pa-blue); }
.pa-search-result-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.pa-search-result-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; font-weight: 600; }
.pa-search-result-go { flex-shrink: 0; font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
.pa-search-result-sub { font-size: 11.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.pa-search-empty { padding: 28px 0 16px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.7; }
.pa-modal.pa-hub-modal { width: min(720px, 92vw); height: auto; max-height: 86vh; }
.pa-hub-tabs { display: flex; gap: 2px; padding: 8px 16px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
.pa-hub-tab { border: none; background: transparent; color: var(--dsw-alias-label-secondary); padding: 7px 12px 8px; border-bottom: 2px solid transparent; border-radius: 6px 6px 0 0; cursor: pointer; font-family: inherit; font-size: 12.5px; font-weight: 500; }
.pa-hub-tab:hover:not(:disabled) { color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-hub-tab:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: -2px; }
.pa-hub-tab-active { color: var(--pa-blue); border-bottom-color: var(--pa-blue); background: var(--pa-blue-soft); font-weight: 600; }
.pa-hub-body { padding: 16px; overflow-y: auto; flex: 1 1 auto; min-height: 120px; }
.pa-hub-section-title { font-size: 12px; font-weight: 650; color: var(--dsw-alias-label-primary); margin-bottom: 8px; }
.pa-hub-list { display: flex; flex-direction: column; gap: 6px; max-height: 230px; overflow-y: auto; padding-right: 2px; }
.pa-hub-item { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; text-align: left; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 8px 10px; cursor: pointer; font-family: inherit; font-size: 12.5px; line-height: 1.4; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.pa-hub-item:hover:not(:disabled) { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); color: var(--pa-blue); }
.pa-hub-item:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: 1px; }
.pa-hub-item:disabled { cursor: default; opacity: .7; }
.pa-hub-item-current { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); }
.pa-hub-item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.pa-hub-item-go { flex-shrink: 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.pa-hub-item:hover:not(:disabled) .pa-hub-item-go { color: var(--pa-blue); }
.pa-hub-hint { font-size: 11.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.pa-hub-error { padding: 8px 10px; border-radius: 7px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 9%, var(--dsw-alias-bg-base)); color: var(--dsw-alias-state-error-primary, #dc2626); font-size: 12px; line-height: 1.6; word-break: break-word; margin-bottom: 10px; }
.pa-form-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.pa-form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
.pa-field-label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; color: var(--dsw-alias-label-primary); }
.pa-menu-wrap { position: relative; display: inline-flex; align-items: center; }
.pa-options-popover { position: absolute; top: calc(100% + 8px); right: 0; z-index: 220; width: 390px; max-width: min(420px, calc(100vw - 32px)); max-height: min(78vh, 760px); overflow-y: auto; box-sizing: border-box; padding: 14px; background: var(--dsw-alias-bg-base, #ffffff); border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.28)); border-radius: 12px; box-shadow: 0 14px 40px rgba(0,0,0,0.18); display: flex; flex-direction: column; gap: 10px; text-align: left; }
.pa-options-title { font-size: 12.5px; font-weight: 650; color: var(--dsw-alias-label-primary); padding-bottom: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.pa-options-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.pa-options-label { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.pa-options-field .pa-input, .pa-options-field .pa-select, .pa-options-field .pa-textarea { width: 100%; box-sizing: border-box; }
.pa-options-textarea { min-height: 64px; resize: vertical; line-height: 1.5; }
.pa-options-check { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; color: var(--dsw-alias-label-primary); }
.pa-options-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.pa-options-note { font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.pa-options-meta { display: flex; flex-direction: column; gap: 6px; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
.pa-hl { background: color-mix(in srgb, var(--pa-blue) 22%, transparent); color: var(--pa-blue); border-radius: 3px; padding: 0 1px; }
.pa-modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.42); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 24px; }
.pa-modal { background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; width: min(1040px, 92vw); height: min(78vh, 860px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.28); }
.pa-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.pa-code-lines { flex: 1; overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 20px; padding: 10px 0 20px; }
.pa-code-line { display: flex; min-width: max-content; }
.pa-code-ln { width: 58px; flex-shrink: 0; text-align: right; padding-right: 14px; color: var(--dsw-alias-label-secondary); opacity: .65; user-select: none; }
.pa-code-text { white-space: pre; padding-right: 24px; }
.pa-toast { position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); background: var(--dsw-alias-bg-overlay, #222); color: var(--dsw-alias-label-primary, #fff); border: 1px solid var(--dsw-alias-border-l2); box-shadow: 0 6px 24px rgba(0,0,0,0.2); padding: 8px 16px; border-radius: 8px; font-size: 12.5px; z-index: 2000; pointer-events: none; }
.pa-graph-toolbar { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; background: var(--dsw-alias-bg-layer-1); flex-shrink: 0; }
.pa-dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.pa-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 6px; font-size: 11.5px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); cursor: pointer; color: var(--dsw-alias-label-primary); font-family: inherit; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.pa-pill:hover { background: var(--pa-blue-soft); border-color: var(--pa-blue-border); color: var(--pa-blue); }
.pa-pill:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: 1px; }
.pa-pill-active { background: var(--pa-blue-soft) !important; color: var(--pa-blue) !important; border-color: var(--pa-blue-border) !important; }
.pa-nav-node { position: relative; }
.pa-nav-row { display: flex; align-items: center; gap: 1px; border-radius: 6px; min-height: 28px; }
.pa-nav-row:hover { background: var(--pa-blue-soft); }
.pa-nav-row:hover .pa-nav-section { color: var(--pa-blue); }
.pa-nav-row .pa-page-item { padding: 4px 8px 4px 4px; background: transparent; flex: 1; min-width: 0; }
.pa-nav-row .pa-page-item:hover { background: transparent; color: var(--pa-blue); }
.pa-nav-row .pa-page-item.pa-page-active { background: var(--pa-blue-soft) !important; }
.pa-nav-chevron { border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; width: 18px; height: 22px; padding: 0; font-size: 11px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; font-family: inherit; border-radius: 4px; }
.pa-nav-chevron:hover { color: var(--pa-blue); background: var(--pa-blue-soft); }
.pa-nav-chevron-empty { opacity: 0.35; pointer-events: none; }
.pa-nav-section { border: none; background: transparent; color: var(--dsw-alias-label-primary); font-weight: 600; font-size: 12.5px; text-align: left; padding: 4px 6px; cursor: pointer; font-family: inherit; line-height: 20px; flex: 1; min-width: 0; }
.pa-nav-section:hover { color: var(--pa-blue); }
.pa-nav-row-top .pa-nav-section { font-weight: 650; }
.pa-nav-children { padding-left: 0; }
.pa-welcome-wrap { flex: 1; min-height: 0; overflow-y: auto; display: flex; align-items: center; justify-content: center; padding: 28px 24px 44px; }
.pa-welcome { width: min(680px, 100%); box-sizing: border-box; padding: 34px 38px 28px; border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.18)); border-radius: 16px; background: linear-gradient(180deg, var(--pa-blue-soft) 0%, var(--dsw-alias-bg-base, #ffffff) 38%); text-align: center; box-shadow: 0 1px 2px rgba(0,0,0,0.03); }
.pa-welcome-icon { width: 60px; height: 60px; margin: 0 auto 14px; border-radius: 16px; display: flex; align-items: center; justify-content: center; background: var(--dsw-alias-bg-base, #ffffff); box-shadow: 0 0 0 1px var(--pa-blue-border), 0 8px 20px color-mix(in srgb, var(--pa-blue) 14%, transparent); }
.pa-welcome-icon img { display: block; border-radius: 12px; }
.pa-welcome-kicker { font-size: 11px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: var(--pa-blue); }
.pa-welcome h2 { margin: 6px 0 10px; font-size: 22px; line-height: 1.4; font-weight: 700; color: var(--dsw-alias-label-primary, #1f2328); }
.pa-welcome-lead { max-width: 500px; margin: 0 auto 18px; font-size: 13px; line-height: 1.75; color: var(--dsw-alias-label-secondary, #666); }
.pa-welcome-path { display: flex; align-items: center; gap: 10px; max-width: 100%; margin: 0 auto 16px; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.18)); border-radius: 8px; background: var(--dsw-alias-bg-base, #ffffff); text-align: left; }
.pa-welcome-path-label { flex-shrink: 0; font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary, #666); }
.pa-welcome-path-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--pa-blue); }
.pa-welcome-points { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 0 0 22px; }
.pa-welcome-point { padding: 3px 10px; border: 1px solid var(--pa-blue-border); border-radius: 999px; background: var(--dsw-alias-bg-base, #ffffff); color: var(--pa-blue); font-size: 11.5px; line-height: 18px; }
.pa-welcome-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.pa-btn-lg { padding: 8px 22px; border-radius: 8px; font-size: 13.5px; line-height: 22px; }
.pa-welcome-links { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 4px 12px; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 12px; }
.pa-welcome-sep { color: var(--dsw-alias-label-secondary, #666); opacity: .45; }
.pa-welcome-hint { max-width: 520px; margin: 14px auto 0; font-size: 11.5px; line-height: 1.7; color: var(--dsw-alias-label-secondary, #666); }
.pa-link:focus-visible { outline: 2px solid var(--pa-blue-border); outline-offset: 1px; border-radius: 4px; }
.pa-article-wrap { position: relative; }
.pa-modal { position: relative; }
.pa-findbar { position: absolute; top: 56px; right: 22px; z-index: 80; display: flex; align-items: center; gap: 4px; padding: 6px 8px; background: var(--dsw-alias-bg-base, #ffffff); border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.28)); border-radius: 10px; box-shadow: 0 8px 26px rgba(0,0,0,0.16); min-width: 290px; max-width: min(420px, calc(100% - 24px)); box-sizing: border-box; }
.pa-find-input { flex: 1 1 auto; width: 150px; min-width: 110px; padding: 3px 8px; }
.pa-find-count { flex-shrink: 0; min-width: 44px; text-align: center; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pa-findbar-modal { top: 58px; right: 16px; z-index: 20; }
::highlight(pa-find-match) { background-color: rgba(65, 118, 230, 0.26); color: inherit; }
::highlight(pa-find-current) { background-color: #4176e6; color: #ffffff; }
::highlight(pa-modal-find-match) { background-color: rgba(65, 118, 230, 0.26); color: inherit; }
::highlight(pa-modal-find-current) { background-color: #4176e6; color: #ffffff; }
@media (max-width: 720px) { .pa-welcome { padding: 26px 20px 22px; } .pa-welcome h2 { font-size: 19px; } }
@media (max-width: 1240px) { .pa-toc { display: none; } }
@media (max-width: 960px) { .pa-sidebar { width: 196px; } }
`;

function createStylesCleaner(doc) {
  let el = null;
  return {
    mount() {
      if (el && el.parentNode) return;
      el = doc.createElement('style');
      el.setAttribute('data-kordvane', 'true');
      el.textContent = PA_CSS;
      (doc.head || doc.documentElement).appendChild(el);
    },
    unmount() {
      try { if (el && el.parentNode) el.parentNode.removeChild(el); } catch { /* ignore */ }
      el = null;
    },
  };
}

const ROLE_COLORS = {
  api: '#4176e6', service: '#5686fe', data: '#3b82f6', ui: '#7aaaff', state: '#60a5fa',
  hook: '#4d93f8', middleware: '#2563eb', util: '#94a3b8', type: '#5b82f6', config: '#64748b',
  test: '#60a5fa', script: '#7aaaff', infra: '#3b82f6', docs: '#a8b3cf', root: '#4176e6', mixed: '#5686fe',
};

function roleColor(role) { return ROLE_COLORS[role] || '#4176e6'; }

function PanelIcon({ size = 20, active }) {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true, focusable: false,
    style: { display: 'block', flexShrink: 0, color: 'var(--dsw-alias-label-primary, #111111)' },
  },
    h('circle', { cx: 18, cy: 18, r: 12.6, fill: 'var(--dsw-alias-bg-base, #ffffff)', stroke: 'currentColor', strokeWidth: 2.2 }),
    h('path', { d: 'M18 6.6 L23.4 18 H18 Z', fill: 'currentColor' }),
    h('path', { d: 'M18 29.4 L12.6 18 H18 Z', fill: 'var(--dsw-alias-bg-base, #ffffff)', stroke: 'currentColor', strokeWidth: 2.2, strokeLinejoin: 'round' }),
    h('circle', { cx: 18, cy: 18, r: 1.5, fill: 'currentColor' })
  );
}

async function copyText(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

// Modal accessibility: focus the first sensible control, trap Tab, close on Esc, and restore focus afterwards.
function useDialogA11y(onClose, active = true) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active || typeof window === 'undefined') return undefined;
    const prevFocus = document.activeElement;
    const focusableSel = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const focusFirst = () => {
      const root = dialogRef.current;
      if (!root) return;
      const pref = root.querySelector('[data-autofocus="1"]');
      const input = root.querySelector('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)');
      const target = pref || input || root.querySelector(focusableSel);
      if (target && typeof target.focus === 'function') target.focus();
    };
    const timer = setTimeout(focusFirst, 20);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || (e.target && e.target.closest && e.target.closest('.pa-findbar'))) return;
        e.preventDefault();
        if (typeof closeRef.current === 'function') closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll(focusableSel)).filter((el) => el.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      try { if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) prevFocus.focus(); } catch { /* ignore */ }
    };
  }, [active]);
  return dialogRef;
}

function highlightTextParts(text, query) {
  const s = String(text == null ? '' : text);
  const q = String(query || '').trim();
  const lq = q.toLowerCase();
  if (!lq) return [s];
  const lower = s.toLowerCase();
  const out = [];
  let pos = 0, idx = 0, guard = 0;
  while (pos < s.length && guard < 80) {
    const at = lower.indexOf(lq, pos);
    if (at < 0) break;
    if (at > pos) out.push(s.slice(pos, at));
    out.push(h('mark', { key: 'hl-' + (idx++), className: 'pa-hl' }, s.slice(at, at + q.length)));
    pos = at + Math.max(1, q.length);
    guard++;
  }
  if (pos < s.length) out.push(s.slice(pos));
  return out;
}

function clearFindHighlights(prefix = 'pa-find') {
  try {
    if (typeof CSS !== 'undefined' && CSS.highlights) {
      CSS.highlights.delete(`${prefix}-match`);
      CSS.highlights.delete(`${prefix}-current`);
    }
  } catch { /* ignore */ }
}

// Collect DOM text ranges for a case-insensitive literal query. Uses CSS Custom Highlight API (no DOM mutation).
function findTextRanges(root, query) {
  if (!root || typeof document === 'undefined') return [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  const parts = [];
  let total = 0;
  let node;
  const skipSel = 'script,style,noscript,textarea,input,select,svg';
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || (parent.closest && parent.closest(skipSel))) continue;
    const data = node.nodeValue || '';
    if (!data) continue;
    nodes.push({ node, start: total, end: total + data.length });
    parts.push(data.toLowerCase());
    total += data.length;
  }
  const hay = parts.join('');
  if (!hay || hay.length < q.length || !nodes.length) return [];
  const locate = (pos) => {
    let lo = 0, hi = nodes.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const n = nodes[mid];
      if (pos < n.start) hi = mid - 1;
      else if (pos >= n.end) lo = mid + 1;
      else return { node: n.node, offset: pos - n.start };
    }
    return null;
  };
  const ranges = [];
  let from = 0;
  while (ranges.length < 3000) {
    const at = hay.indexOf(q, from);
    if (at < 0) break;
    const s = locate(at), e = locate(at + q.length - 1);
    if (s && e) {
      try {
        const r = document.createRange();
        r.setStart(s.node, s.offset);
        r.setEnd(e.node, e.offset + 1);
        if (!r.collapsed) ranges.push(r);
      } catch { /* skip malformed range */ }
    }
    from = at + Math.max(1, q.length);
  }
  return ranges;
}

function applyFindHighlights(ranges, index, prefix = 'pa-find') {
  try {
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
    const all = new Highlight(...ranges.map((r) => r.cloneRange()));
    CSS.highlights.set(`${prefix}-match`, all);
    if (index >= 0 && index < ranges.length) {
      const cur = new Highlight(ranges[index].cloneRange());
      cur.priority = 10;
      CSS.highlights.set(`${prefix}-current`, cur);
    } else {
      CSS.highlights.delete(`${prefix}-current`);
    }
  } catch { /* highlight API unavailable */ }
}

function scrollToFindRange(range) {
  try {
    if (!range) return;
    const start = range.startContainer;
    const el = start && start.nodeType === 1 ? start : (start && start.parentElement);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', inline: 'nearest' });
  } catch { /* ignore */ }
}

function findOccurrenceBeforeLine(markdown, query, line) {
  const q = String(query || '').trim().toLowerCase();
  const n = Number(line) || 0;
  if (!q || n <= 1) return 0;
  const lines = String(markdown || '').split(/\r?\n/);
  const upto = lines.slice(0, Math.min(lines.length, n - 1)).join('\n').toLowerCase();
  let count = 0, pos = 0;
  while (true) {
    const at = upto.indexOf(q, pos);
    if (at < 0) break;
    count++;
    pos = at + Math.max(1, q.length);
  }
  return count;
}

function FindBar({ inputRef, query, info, onChange, onNext, onPrev, onClose, placeholder, className, style }) {
  return h('div', {
    className: 'pa-findbar' + (className ? ' ' + className : ''),
    role: 'search', 'aria-label': '页内查找', style, onMouseDown: (e) => e.stopPropagation(),
  },
    h('input', {
      ref: inputRef, className: 'pa-input pa-find-input', value: query || '',
      placeholder: placeholder || '在当前页面中查找…', 'aria-label': '在当前页面查找',
      spellCheck: false, autoCorrect: 'off', autoCapitalize: 'off',
      onChange: (e) => onChange(e.target.value),
      onKeyDown: (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) onPrev(); else onNext(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      },
    }),
    h('span', { className: 'pa-find-count', 'aria-live': 'polite' },
      info.total > 0 ? `${info.index + 1} / ${info.total}` : ((query || '').trim() ? '0 个匹配' : '')
    ),
    h('button', { type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '上一个匹配 (Shift+Enter)', 'aria-label': '上一个匹配', disabled: info.total === 0, onClick: onPrev }, '↑'),
    h('button', { type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '下一个匹配 (Enter)', 'aria-label': '下一个匹配', disabled: info.total === 0, onClick: onNext }, '↓'),
    h('button', { type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '关闭查找 (Esc)', 'aria-label': '关闭查找', onClick: onClose }, '×')
  );
}
