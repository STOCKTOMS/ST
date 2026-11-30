
const listCss = `
.request-list-header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:14px}
.request-list-title{margin:0;color:#172b4d;font-size:20px;line-height:1.35;font-weight:750}
.request-list-subtitle{margin:5px 0 0;color:#64748b;font-size:13px}
.request-list-count{display:inline-flex;padding:4px 10px;border-radius:999px;background:#edf4fb;color:#315b85;font-size:12px;font-weight:700}
.request-list-toolbar{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin:12px 0 16px}
.request-list-label,.history-field-label{display:grid;gap:6px;color:#475569;font-size:12px;font-weight:700}
.request-list-input{min-width:210px;width:100%;box-sizing:border-box;min-height:40px;padding:9px 11px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#172b4d;font:inherit;font-size:14px}
.request-list-input:focus,.request-list-page input:focus,.request-list-page select:focus{outline:3px solid #315b8522;border-color:#4776a5}
.request-list-cards{display:grid;gap:10px;min-width:0}
.request-list-card{display:flex;align-items:center;justify-content:space-between;gap:14px;min-width:0;padding:14px 15px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;box-shadow:0 1px 2px #0f172a09}
.request-list-card-content{display:flex;align-items:center;justify-content:space-between;gap:12px;flex:1;min-width:0;flex-wrap:wrap}
.request-list-card-main{display:grid;gap:5px;min-width:0}
.request-list-card-main-inline,.request-list-number-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.request-list-number-button{padding:0;border:0;background:transparent;color:#245b91;font:inherit;text-align:left;cursor:pointer}
.request-list-number-button:hover{text-decoration:underline}
.request-list-inline-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap;color:#64748b;font-size:12px}
.request-list-inline-meta-item{display:inline-flex;align-items:center;gap:4px}
.request-list-inline-meta-separator{color:#cbd5e1}
.request-list-status{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:4px 9px;border-radius:999px;background:#f1f5f9;color:#475569;font-size:11px;font-weight:700;white-space:nowrap}
.request-list-status-dot{width:7px;height:7px;border-radius:50%;background:currentColor}
.request-list-empty,.request-list-empty-title,.empty-state{padding:24px 16px;color:#64748b;text-align:center;font-size:13px}
.request-list-empty-title{padding-bottom:4px;color:#334155;font-weight:750}
.request-list-page .search-input{min-height:40px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:9px;padding:9px 11px}
.request-person-sub{display:block;margin-top:2px;color:#64748b;font-size:11px;font-weight:400}
.request-list-page .parts-table{width:100%;border-collapse:collapse}
.request-list-page .parts-table th,.request-list-page .parts-table td{padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:middle}
.request-list-page .parts-table th{color:#475569;background:#f8fafc;font-size:12px}
.request-list-page .table-wrap{width:100%;overflow-x:auto}
.request-list-page .rq-tabs,.request-list-page .rq-stages{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.request-list-page .rq-stage{border:1px solid #dbe3ec;border-radius:999px;padding:7px 12px;background:#fff;color:#475569;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
.request-list-page .rq-stage.on{color:#fff;background:#315b85;border-color:#315b85}
.request-list-page .rq-steps{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.request-list-page .rq-step{padding:4px 7px;border-radius:6px;background:#f1f5f9;color:#64748b;font-size:10px}
.request-list-page .rq-step.on{background:#dbeafe;color:#1d4ed8;font-weight:700}
.request-list-page .rq-line{color:#cbd5e1}
.history-detail-header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid #e2e8f0}
.history-detail-title{color:#172b4d;font-size:20px;line-height:1.4;font-weight:750;overflow-wrap:anywhere}
.history-detail-shell{display:grid;gap:12px;min-width:0;padding:14px;border:1px solid #e2e8f0;border-radius:12px;background:#fff}
.history-section-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.history-section-heading h3{margin:0;color:#334155;font-size:15px}
.history-section-heading>span{color:#64748b;font-size:12px}
.history-items-list{display:grid;gap:9px;min-width:0}
.history-item-line{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:start;gap:10px;padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#fff}
.history-item-index{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#edf4fb;color:#315b85;font-size:12px;font-weight:750}
.history-item-name-wrap{display:grid;gap:3px;min-width:0}
.history-item-name{color:#1e293b;font-size:14px;font-weight:700;overflow-wrap:anywhere}
.history-item-code{color:#315b85;font-size:12px;font-weight:700}
.history-item-description,.history-item-note{color:#64748b;font-size:12px;line-height:1.5;overflow-wrap:anywhere}
.history-item-quantities{display:flex;align-items:center;gap:7px;flex-wrap:wrap;justify-content:flex-end}
.history-quantity{display:inline-flex;align-items:center;gap:4px;padding:5px 8px;border-radius:7px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:700;white-space:nowrap}
.history-quantity-reserved{background:#eff6ff;color:#1d4ed8}
.history-item-unit{color:#64748b;font-size:11px}
.history-requester-meta{display:flex;gap:8px 16px;flex-wrap:wrap;color:#64748b;font-size:12px}
.history-requester-meta-item{display:inline-flex;align-items:center;gap:5px}
.history-empty{padding:18px;border:1px dashed #cbd5e1;border-radius:10px;color:#64748b;text-align:center;font-size:13px}
.return-detail-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;padding:12px;border:1px solid #e2e8f0;border-radius:10px}
.return-detail-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.history-items-section{display:grid;gap:12px}
.return-item-line.history-item-line{grid-template-columns:minmax(0,1fr);gap:10px}
.return-item-line .history-item-description{display:flex;align-items:flex-start;gap:10px;min-width:0;color:inherit;font-size:inherit}
.return-item-line .history-item-index{flex:0 0 26px}
.return-item-line .history-item-name-wrap{flex:1 1 auto;min-width:0}
.return-item-line .history-item-name{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;overflow-wrap:break-word;word-break:normal;white-space:normal;line-height:1.5}
.return-item-line .history-item-quantities{grid-column:auto;justify-content:flex-start;padding-left:36px}
.history-detail-shell .is-clickable{border:1px solid #e2e8f0}
.history-detail-shell input,.history-detail-shell textarea,.history-detail-shell select,.stock-request-history input,.stock-request-history textarea,.stock-request-history select{max-width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:9px 11px;font:inherit}
.stock-request-history .btn-action{min-height:36px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#334155;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
.stock-request-history .btn-action:disabled{opacity:.55;cursor:not-allowed}
.stock-request-history .btn-approve{border-color:#86c7a5;background:#ecfdf5;color:#047857}
.stock-request-history .btn-reject{border-color:#fecaca;background:#fef2f2;color:#b91c1c}
.stock-request-history .btn-cancel{color:#475569}
.stock-request-history .error-message{padding:10px 12px;border-radius:8px;background:#fef2f2;color:#b91c1c;font-size:13px}
.stock-request-history .success-message,.stock-request-history .message{padding:10px 12px;border-radius:8px;background:#ecfdf5;color:#047857;font-size:13px}
.stock-request-history .text-action{padding:0;border:0;background:transparent;color:#2563a3;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer}
@media(max-width:640px){.request-list-header{align-items:stretch}.request-list-card{align-items:stretch;flex-direction:column;padding:12px}.request-list-card-content{align-items:flex-start;flex-direction:column}.request-list-toolbar{align-items:stretch;flex-direction:column}.request-list-input{min-width:0}.history-item-line{grid-template-columns:26px minmax(0,1fr)}.history-item-quantities{grid-column:2;justify-content:flex-start}.return-detail-row,.return-detail-split{grid-template-columns:minmax(0,1fr)}.history-detail-title{font-size:18px}}
`;

export function RequestListStyle() {
  return <style data-request-list-style="true">{listCss}</style>;
}

export function RequestDetailStyle() {
  return <style data-request-detail-style="true">{listCss}</style>;
}

export default RequestListStyle;
