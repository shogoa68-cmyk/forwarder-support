/* cyberport.js — サイバーポート（Cyber Port Ver.2）連携の「ブラウザ側の窓口」。
 * 通信はすべて Supabase の Edge Function「cp-proxy」を通す（接続情報・トークンはブラウザに置かない）。
 * cp-proxy が通すのは許可された GET（読み取り）と、決まった書き込み 1 つ（取引の作成・管理者だけ）だけ（supabase/functions/cp-proxy/logic.ts）。
 * 画面側（サイバーポート画面など）は、このファイルの CyberPort.* だけを呼ぶ＝連携先が変わってもここだけ直せばよい。
 * 設計は docs/サイバーポート連携_設計案.md、手順は docs/サイバーポート連携-セットアップ.md。
 *
 *   CyberPort.ping()                      → {ok, message, tokenHost, apiHost}  接続情報でトークンが取れるかの確認
 *   CyberPort.get(path, query)            → {ok, api, status, data}            許可された読み取り API を 1 回呼ぶ
 *   CyberPort.tradesSearch(query)         取引の検索（keyword に取引番号・B/L・ブッキング・社内管理番号・インボイス）
 *   CyberPort.colinsVessels(dir, 港コード, query) / colinsContainers(dir, 番号, query)   COLINS の本船の動静・コンテナの状況
 *   CyberPort.tradeCreate({tradeName, tradeType})  取引を 1 件作る（管理者だけ・同じ取引名があれば 409 exists＋tradeNo）
 *   CyberPort.reportKeys({reportType, tradeNo, vesselName, voyageNo, bookingNo, blNo, containers, dry})  帳票の提出で番号を書き込む（管理者だけ）
 *   CyberPort.normalizeNo(s)              番号の整え（全角→半角・空白除去・大文字化・コンテナ番号のハイフン除去）
 * 失敗は Error（code と message が日本語）。code：login／network／nofunction／cp_not_configured／token_failed／
 *   upstream_auth／not_found／upstream_error／upstream_network／rate_limited／path_not_allowed … */
(function () {
  'use strict';

  function cfg() { return window.CLOUD_CONFIG || {}; }
  function fnUrl() { return String(cfg().url || '').replace(/\/$/, '') + '/functions/v1/cp-proxy'; }
  function client() { return typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; }
  function mkErr(code, msg, extra) { var e = new Error(msg); e.code = code; if (extra) Object.assign(e, extra); return e; }

  function normalizeNo(raw) {
    // 全角をそろえ（ＭＳＫＵ１２３…・－）、空白を外し、英字を大文字に。ハイフンは番号の一部のため残すが、
    // コンテナ番号の書き方「MSKU 123456-7」「MSKU-1234567」のハイフンは外す（意地悪テスト 2026-12-28）
    var s = String(raw == null ? '' : raw);
    try { s = s.normalize('NFKC'); } catch (e) {}
    s = s.replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, '-').replace(/\s+/g, '').toUpperCase();
    return /^[A-Z]{4}-?\d{6}-?\d$/.test(s) ? s.replace(/-/g, '') : s;
  }

  async function headers() {
    var c = client();
    var s = c ? (await c.auth.getSession()).data.session : null;
    if (!s) throw mkErr('login', 'ログインが必要です（右上の「Google でログイン」）');
    return { Authorization: 'Bearer ' + s.access_token, apikey: cfg().publishableKey, 'Content-Type': 'application/json' };
  }

  async function post(body) {
    if (!cfg().url) throw mkErr('network', 'クラウドの接続設定がありません');
    var res;
    try {
      res = await fetch(fnUrl(), { method: 'POST', headers: await headers(), body: JSON.stringify(body) });
    } catch (e) {
      if (e && e.code) throw e;
      throw mkErr('network', '通信できませんでした。インターネット接続を確認し、Edge Function の CP_ALLOWED_ORIGINS に「' + (window.location && window.location.origin) + '」が入っているかも確認してください');
    }
    var j = await res.json().catch(function () { return {}; });
    // 関数そのものが無いとき（未デプロイ）は 404。サイバーポート側のエラーは cp-proxy が 502 で返す。
    if (res.status === 404 && !j.error) throw mkErr('nofunction', 'サーバー側が未設定です（Edge Function「cp-proxy」を配置してください）');
    if (!res.ok || j.ok === false) {
      throw mkErr(j.error || 'error', j.message || ('エラー（' + res.status + '）'), { status: res.status, upstreamStatus: j.upstreamStatus || null, detail: j.detail || '', tradeNo: j.tradeNo || '' });
    }
    return j;
  }

  window.CyberPort = {
    normalizeNo: normalizeNo,
    ping: function () { return post({ action: 'ping' }); },
    get: function (path, query) { return post({ action: 'get', path: path, query: query || {} }); },
    // 書き込み（取引の作成）。組織 ID はサーバー側の設定（CP_ORGANIZATION_ID）で、画面からは渡さない
    tradeCreate: function (o) { o = o || {}; return post({ action: 'write', op: 'trade_create', tradeName: String(o.tradeName || ''), tradeType: o.tradeType === 'Export' ? 'Export' : 'Import' }); },
    // 帳票の提出で、取引の記録へ番号を入れる（管理者だけ）。reportType＝'si'（船積依頼書）｜'bkr'（ブッキング依頼書）｜'ii'（輸入指図書）。dry:true は確認だけ（書き込まない）
    reportKeys: function (o) {
      o = o || {};
      var ty = o.reportType === 'bkr' || o.reportType === 'ii' ? o.reportType : 'si';
      var cp = o.cp && typeof o.cp === 'object' && ty !== 'bkr' && Object.keys(o.cp).length ? o.cp : undefined;
      return post({ action: 'write', op: 'report_keys', dry: o.dry === true, reportType: ty, tradeNo: String(o.tradeNo || ''),
        vesselName: String(o.vesselName || ''), voyageNo: String(o.voyageNo || ''), bookingNo: String(o.bookingNo || ''), blNo: String(o.blNo || ''), containers: Array.isArray(o.containers) ? o.containers : [],
        si: o.si && typeof o.si === 'object' && ty === 'si' ? o.si : undefined,   // si＝AI で読んで確かめた SI の内容（js/ship-doc-ai.js・船積依頼書だけ）
        cp: cp });   // cp＝「📚 すべての項目」で入れた値（{ 'contract.incoterms': 'FOB', … }・船積依頼書と輸入指図書）
    },
    // ---- 画面向けの入口（名前と取り方をここに集める） ----
    tradesSearch: function (query) { return this.get('/API/v2/Trades/Search', query); },
    tradeHistories: function (query) { return this.get('/API/v2/Trades/Histories/GetList', query); },
    messageDetails: function (historyId) { return this.get('/API/v2/Trades/Messages/GetDetails/' + encodeURIComponent(historyId)); },
    // COLINS（コンテナ物流情報）：direction は 'import'（輸入）／'export'（輸出）。
    //   本船の動静：港コード（UN/LOCODE 5桁・例 JPTYO）必須。query に vesselName・voyageNo・scacCode・callsign（任意）
    colinsVessels: function (direction, portCode, query) {
      var port = normalizeNo(portCode);
      return this.get('/API/v2/ColinsViewers/Get' + (direction === 'export' ? 'Export' : 'Import') + 'Vessels/' + encodeURIComponent(port), query);
    },
    //   コンテナの状況：コンテナ番号、または 輸入＝B/L番号／輸出＝ブッキング番号 のどれかで探す（番号は整えてから送る）
    colinsContainers: function (direction, no, query) {
      var n = normalizeNo(no), q = Object.assign({}, query || {});
      if (n) {
        if (/^[A-Z]{4}\d{7}$/.test(n)) q.containerNo = n;
        else if (direction === 'export') q.bookingNoList = [n];
        else q.blNoList = [n];
      }
      return this.get('/API/v2/ColinsViewers/Get' + (direction === 'export' ? 'Export' : 'Import') + 'Containers', q);
    },
    // ターミナルの一覧（コード→名前）。portCode（UN/LOCODE）で絞れる。応答は [{terminalCode, terminalName, terminalNameAb, terminalNameEn, …}]
    terminals: function (portCode) {
      var port = normalizeNo(portCode);
      return this.get('/API/v2/Terminals/GetList', port ? { portCode: port } : {});
    },
    // 通知できる操作の一覧（Webhook で何を知らせてもらえるか）。応答は [{notifiableOperationCode, operationType, reportType, process}]
    // 取引の中の帳票（読み取りだけ）：作れる種類（組織 ID はサーバーが付ける）と、すでにある帳票の一覧・1 件
    reportsCreatable: function (tradeNo) { return this.get('/API/v2/Trades/Reports/GetCreatable/' + encodeURIComponent(tradeNo)); },
    reportsList: function (tradeNo) { return this.get('/API/v2/Trades/Reports/GetList/' + encodeURIComponent(tradeNo)); },
    report: function (reportId) { return this.get('/API/v2/Trades/Reports/Get/' + encodeURIComponent(reportId)); },
    notifiableOperations: function () { return this.get('/API/v2/Master/NotifiableOperations/GetList', {}); },
    // 操作履歴 1 件の詳細（Webhook の通知に入っている historyId で引く）
    tradeHistory: function (historyId) { return this.get('/API/v2/Trades/Histories/Get/' + encodeURIComponent(historyId)); },
    colinsImportContainers: function (query) { return this.get('/API/v2/ColinsViewers/GetImportContainers', query); },
    colinsExportContainers: function (query) { return this.get('/API/v2/ColinsViewers/GetExportContainers', query); }
  };
})();
