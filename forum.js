/* 临江论坛 · 回帖前端
   用法：在任何页面加
     <div id="lj-forum" data-thread="8831"></div>
     <script src="forum.js"></script>
   配置写在 forum-config.js 里。
*/
(function () {
  var cfg = window.LJ_CONFIG || {};
  if (!cfg.url || !cfg.key) {
    console.warn('[临江论坛] 未配置 Supabase');
    return;
  }

  var box = document.getElementById('lj-forum');
  if (!box) return;
  var thread = box.getAttribute('data-thread') || '0';
  var offset = parseInt(box.getAttribute('data-offset') || '0', 10);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
           ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function getNick() {
    return localStorage.getItem('lj_nick') || '';
  }
  function setNick(v) {
    localStorage.setItem('lj_nick', v);
  }

  function render() {
    box.innerHTML =
      '<div class="cat" style="margin-top:14px;">网友回复</div>' +
      '<table class="tb" id="lj-list"><tr><td style="color:#888;">正在加载…</td></tr></table>' +
      '<div class="fastreply" style="margin-top:10px;">' +
      '  <div style="color:#666;margin-bottom:6px;">发表回复（游客可回复，请自取昵称）</div>' +
      '  <div style="margin-bottom:8px;">' +
      '    昵称：<input id="lj-nick" class="txt" maxlength="16" style="width:140px;height:20px;border:1px solid #A9BCCF;font:12px 宋体;padding:1px 3px;" value="' + esc(getNick()) + '">' +
      '    <span style="color:#999;">（“临江小马”“admin”“土行孙”等为保留昵称）</span>' +
      '  </div>' +
      '  <textarea id="lj-body" maxlength="2000" placeholder="说点什么…"></textarea>' +
      '  <div class="btns"><input class="sub" type="button" id="lj-send" value="发表回复"> ' +
      '  <span id="lj-msg" style="color:#8C2F2F;font-size:12px;"></span></div>' +
      '</div>';
    document.getElementById('lj-send').onclick = send;
    load();
  }

  function load() {
    var url = cfg.url + '/rest/v1/posts_with_floor?thread_id=eq.' + encodeURIComponent(thread) +
              '&select=floor,nickname,body,created_at&order=created_at.asc';
    fetch(url, { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } })
      .then(function (r) { return r.json(); })
      .then(function (rows) {
        var list = document.getElementById('lj-list');
        if (!rows || !rows.length) {
          list.innerHTML = '<tr><td style="color:#888;">暂无回复。</td></tr>';
          return;
        }
        var html = '';
        rows.forEach(function (r) {
          html +=
            '<tr><td style="width:150px;background:#F2F6FA;border-right:1px solid #E5EDF2;vertical-align:top;">' +
            '  <div style="font-weight:bold;color:#0066CC;">' + esc(r.nickname) + '</div>' +
            '  <div style="color:#888;font-size:12px;margin-top:4px;">游客</div>' +
            '  <div style="color:#999;font-size:12px;margin-top:8px;">' + (r.floor + 4) + ' 楼</div>' +
            '</td><td style="vertical-align:top;">' +
            '  <div style="color:#999;font-size:12px;margin-bottom:8px;">发表于 ' + fmtTime(r.created_at) + '</div>' +
            '  <div style="font-size:14px;line-height:1.9;">' + esc(r.body).replace(/\n/g, '<br>') + '</div>' +
            '</td></tr>';
        });
        list.innerHTML = html;
        // 同步页头的“回复: N”
        try {
          var n = rows.length;
          var tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          var t;
          while ((t = tw.nextNode())) {
            if (/回复:\s*\d+/.test(t.nodeValue)) {
              t.nodeValue = t.nodeValue.replace(/回复:\s*\d+/, '回复: ' + (offset + n));
              break;
            }
          }
        } catch (e) {}
      })
      .catch(function () {
        document.getElementById('lj-list').innerHTML =
          '<tr><td style="color:#8C2F2F;">加载失败，请检查网络。</td></tr>';
      });
  }

  function send() {
    var nick = document.getElementById('lj-nick').value.trim();
    var body = document.getElementById('lj-body').value.trim();
    var msg = document.getElementById('lj-msg');
    msg.textContent = '';
    if (nick.length < 1) { msg.textContent = '请填写昵称'; return; }
    var RESERVED = ['临江小马', 'admin', '土行孙', '老K'];
    if (RESERVED.indexOf(nick) >= 0) { msg.textContent = '该昵称已被保留'; return; }
    if (body.length < 1) { msg.textContent = '请写点内容'; return; }

    fetch(cfg.url + '/rest/v1/posts', {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: 'Bearer ' + cfg.key,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ thread_id: thread, nickname: nick, body: body })
    }).then(function (r) {
      if (r.ok) {
        setNick(nick);
        document.getElementById('lj-body').value = '';
        load();
      } else {
        return r.text().then(function (t) {
          if (t.indexOf('该昵称已被保留') >= 0) msg.textContent = '该昵称已被保留';
          else msg.textContent = '发表失败，请稍后再试';
        });
      }
    }).catch(function () { msg.textContent = '网络错误'; });
  }

  render();
})();
