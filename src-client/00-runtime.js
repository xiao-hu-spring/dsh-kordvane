// Shared helpers, theme-token CSS and SVG icons (concatenated into client.js).

const h = React.createElement;
const { useState, useEffect, useMemo, useRef, useCallback } = React;
const KORDVANE_ICON_URI = 'data:image/png;base64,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';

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
.pa-sidebar-count { margin-top: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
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
  return h('img', {
    src: KORDVANE_ICON_URI, width: size, height: size, alt: '', draggable: false, 'aria-hidden': true,
    style: { display: 'block', flexShrink: 0, borderRadius: Math.max(4, Math.round(size * 0.2)), ...(active ? { boxShadow: '0 0 0 2px color-mix(in srgb, var(--dsw-alias-link, #4176e6) 45%, transparent)' } : {}) },
  });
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
