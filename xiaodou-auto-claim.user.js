// ==UserScript==
// @name         BetterOPC 小豆邀请码自动抢码
// @namespace    https://betteropc.com/
// @version      1.2
// @description  每2秒检查一次小豆邀请码，有码立刻自动揭晓；抢到第1个弹窗响铃通知并继续抢，抢到第2个停
// @author       小橙
// @match        https://betteropc.com/ai-products/invite-codes/xiaodou*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  var API = '/api/public/invite-codes/xiaodou?locale=zh-CN';
  var REVEAL_URL = '/api/public/invite-codes/xiaodou';
  var LOCK_KEY = 'xiaodou_autoclaim_lock';
  var POLL_MS = 2000;
  var TARGET = 2; // 抢到2个停

  var stopped = false;
  var checks = 0;
  var fail429 = 0;
  var myLock = false;
  var claimedCodes = [];

  // ---------- 小面板 ----------
  var panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;top:12px;right:12px;z-index:99999;background:rgba(0,0,0,.82);color:#fff;padding:10px 12px;border-radius:10px;font-size:13px;line-height:1.7;max-width:280px;box-shadow:0 2px 12px rgba(0,0,0,.4)';
  panel.innerHTML = '<b>自动抢码运行中</b><br><span id="ac-status">启动中…</span><br>' +
    '<span id="ac-info"></span><br><span id="ac-got"></span><br>' +
    '<button id="ac-stop" style="margin-top:6px;padding:3px 10px;border-radius:6px;border:none;background:#e5484d;color:#fff;cursor:pointer">停止</button>';
  document.body.appendChild(panel);
  var statusEl = panel.querySelector('#ac-status');
  var infoEl = panel.querySelector('#ac-info');
  var gotEl = panel.querySelector('#ac-got');
  panel.querySelector('#ac-stop').onclick = function () {
    stopped = true;
    if (myLock) { try { localStorage.removeItem(LOCK_KEY); } catch (e) {} }
    statusEl.textContent = '已停止';
  };

  function setInfo(msg) { infoEl.textContent = msg; }
  function refreshGot() {
    gotEl.textContent = claimedCodes.length
      ? '已抢到 ' + claimedCodes.length + ' / ' + TARGET + ' 个：' + claimedCodes.join('、')
      : '';
  }

  // ---------- 防多开：同一时间只允许一个标签页抢 ----------
  function tryLock() {
    try {
      var raw = localStorage.getItem(LOCK_KEY);
      if (raw) {
        var t = parseInt(raw, 10);
        if (!isNaN(t) && Date.now() - t < 6000) return false; // 别的标签页正在抢
      }
      localStorage.setItem(LOCK_KEY, String(Date.now()));
      myLock = true;
      return true;
    } catch (e) { return true; }
  }
  function heartbeat() {
    if (myLock && !stopped) {
      try { localStorage.setItem(LOCK_KEY, String(Date.now())); } catch (e) {}
    }
  }
  setInterval(heartbeat, 2000);

  // ---------- 响铃 ----------
  function beep() {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 300, 600, 900].forEach(function (delay) {
        setTimeout(function () {
          var o = ctx.createOscillator(), g = ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.frequency.value = 880; o.start();
          g.gain.setValueAtTime(0.25, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
          o.stop(ctx.currentTime + 0.3);
        }, delay);
      });
    } catch (e) {}
  }

  // ---------- 抢到后的展示 ----------
  function codeListHtml() {
    return claimedCodes.map(function (c, i) {
      return '<div style="margin:6px 0"><span style="font-size:14px;color:#666">第 ' + (i + 1) + ' 个：</span>' +
        '<span style="font-size:32px;font-weight:bold;letter-spacing:4px;color:#111">' + c + '</span> ' +
        '<button data-copy="' + c + '" style="padding:6px 12px;font-size:14px;border-radius:6px;border:none;background:#1677ff;color:#fff;cursor:pointer">复制</button></div>';
    }).join('');
  }

  function showClaimedOverlay(final) {
    // 先清掉旧的弹窗
    var old = document.getElementById('ac-overlay');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'ac-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center';
    ov.innerHTML = '<div style="background:#fff;border-radius:16px;padding:28px 36px;text-align:center;max-width:92%">' +
      '<div style="font-size:26px;font-weight:bold;color:#e5484d">' +
      (final ? '两个都抢到了！' : '抢到第 ' + claimedCodes.length + ' 个了！继续抢下一个…') + '</div>' +
      '<div style="margin:14px 0 6px">' + codeListHtml() + '</div>' +
      (final
        ? '<div style="font-size:13px;color:#888;margin-top:12px">马上去小豆官方页面兑换，兑换完再关这个页面</div>'
        : '<div style="font-size:13px;color:#888;margin-top:12px">点下面继续抢第 2 个，弹窗不影响后台抢码</div>' +
          '<button id="ac-close" style="margin-top:10px;padding:8px 20px;font-size:15px;border-radius:8px;border:1px solid #ccc;background:#fff;cursor:pointer">知道了，继续抢</button>') +
      '</div>';
    document.body.appendChild(ov);
    ov.querySelectorAll('[data-copy]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-copy');
        var done = function () { b.textContent = '已复制'; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(done, done);
        } else { done(); }
      };
    });
    if (!final) {
      ov.querySelector('#ac-close').onclick = function () { ov.remove(); };
    }
  }

  function onClaimed(code) {
    if (claimedCodes.indexOf(code) >= 0) return; // 同一个码不重复算
    claimedCodes.push(code);
    refreshGot();
    beep();
    document.title = '【抢到第 ' + claimedCodes.length + ' 个】' + code;
    if (claimedCodes.length >= TARGET) {
      stopped = true;
      if (myLock) { try { localStorage.removeItem(LOCK_KEY); } catch (e) {} }
      statusEl.textContent = '两个都抢到了，已停止';
      showClaimedOverlay(true);
    } else {
      statusEl.textContent = '抢到第 ' + claimedCodes.length + ' 个，继续抢第 ' + (claimedCodes.length + 1) + ' 个…';
      showClaimedOverlay(false);
    }
  }

  // ---------- 主循环 ----------
  function poll() {
    if (stopped) return;
    if (!myLock) {
      statusEl.textContent = '另一标签页正在抢，本页待命中…';
      setTimeout(function () { if (!stopped && tryLock()) { statusEl.textContent = '已接管，开始抢码'; poll(); } else { poll(); } }, 5000);
      return;
    }
    fetch(API, { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401) { stopped = true; statusEl.textContent = '登录失效了，请重新登录后再刷新页面'; return null; }
        if (r.status === 429) {
          fail429++;
          statusEl.textContent = '被站方限流了，歇 10 秒再试（第 ' + fail429 + ' 次）';
          setTimeout(poll, 10000);
          return null;
        }
        if (!r.ok) { statusEl.textContent = '请求失败 HTTP ' + r.status + '，继续检查'; setTimeout(poll, POLL_MS); return null; }
        fail429 = 0;
        return r.json();
      })
      .then(function (d) {
        if (!d) return;
        checks++;
        var remain = d.quota && typeof d.quota.remaining === 'number' ? d.quota.remaining : '?';
        setInfo('已检查 ' + checks + ' 次 · 今日剩 ' + remain + ' 次 · ' + new Date().toLocaleTimeString());
        if (d.quota && d.quota.remaining === 0) {
          stopped = true;
          statusEl.textContent = '今日揭晓额度已用完（0 次），已停止';
          return;
        }
        var card = (d.cards || []).find(function (c) { return c.state === 'available'; });
        if (d.available > 0 && card) {
          statusEl.textContent = '发现有码，正在揭晓…';
          fetch(REVEAL_URL, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reveal', id: card.id })
          })
            .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
            .then(function (res) {
              var code = res.body && res.body.code;
              if (res.ok && code) { onClaimed(code); if (!stopped) setTimeout(poll, POLL_MS); return; }
              if (res.body && res.body.error === 'reveal_limit') {
                stopped = true; statusEl.textContent = '今日揭晓额度已用完'; return;
              }
              // 被别人先抢走了，或其他错误：等页面自己更新后继续抢
              statusEl.textContent = '揭晓失败（可能被别人先抢了），继续盯着…';
              setTimeout(function () {
                var strong = document.querySelector('[data-invite-card="' + card.id + '"] strong');
                if (strong && strong.textContent && strong.textContent.indexOf('•') < 0) {
                  onClaimed(strong.textContent.trim());
                  if (!stopped) setTimeout(poll, POLL_MS);
                  return;
                }
                poll();
              }, 800);
            })
            .catch(function () { statusEl.textContent = '揭晓请求出错，继续盯着…'; setTimeout(poll, POLL_MS); });
          return;
        }
        statusEl.textContent = '没有码，继续盯着…';
        setTimeout(poll, POLL_MS);
      })
      .catch(function () {
        statusEl.textContent = '网络出错，2 秒后重试';
        setTimeout(poll, POLL_MS);
      });
  }

  if (tryLock()) { poll(); }
  else {
    statusEl.textContent = '另一标签页正在抢，本页待命中…';
    setTimeout(poll, 5000);
  }
})();
