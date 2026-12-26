// Sacred Sampling Solutions — shared behavior
(function () {
  var root = document.documentElement;

  // Affiliate referral capture. A ?ref=CODE link from a Sacred Partner is
  // remembered for 60 days and sent with any order the visitor places, so the
  // commission can be reconciled against that partner's code (last-touch wins).
  (function () {
    try {
      var rc = new URLSearchParams(location.search).get('ref');
      if (!rc) return;
      rc = rc.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
      if (rc) localStorage.setItem('sss_ref', JSON.stringify({ code: rc, t: Date.now() }));
    } catch (e) {}
  })();

  // ── Free guide signup (homepage "Not Ready to Test Yet?") ──────────────────
  // Same flow as the welcome popup: add to the Mailjet list, alert info@, log the
  // lead in the portal, then hand over the guide + checklist right away.
  (function () {
    var MJ = 'https://15q4o.mjt.lu/wgt/15q4o/0yyg/subscribe?c=603a85a3';
    var GUIDE = '/assets/home-environmental-testing-guide.pdf';
    var CHECK = '/assets/whole-home-safety-check.pdf';
    function ok(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
    [].forEach.call(document.querySelectorAll('form[data-guide-form]'), function (f) {
      var msg = f.parentNode.querySelector('.capture-msg');
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = f.querySelector('input[type=email]');
        var email = (input.value || '').trim();
        if (!ok(email)) {
          if (msg) { msg.className = 'capture-msg err'; msg.textContent = 'Please enter a valid email address.'; }
          input.focus(); return;
        }
        try { localStorage.setItem('sss_lead', email); } catch (x) {}
        try { fetch(MJ, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ Email: email, Fields: [] }) }).catch(function () {}); } catch (x) {}
        try {
          fetch('https://formsubmit.co/ajax/info@sacredsamplingsolutions.com', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ _subject: 'New guide signup — ' + email, event: 'Homepage guide signup', email: email, page: location.href })
          }).catch(function () {});
        } catch (x) {}
        try { if (window.ssLead) window.ssLead({ type: 'welcome', email: email, message: 'Homepage free guide signup' }); } catch (x) {}
        if (window.gtag) window.gtag('event', 'generate_lead', { event_label: 'homepage_guide' });
        if (window.fbq) window.fbq('track', 'Lead');
        f.outerHTML = '<div class="capture-done">' +
          '<p><b>You\'re in.</b> Your guide and checklist are ready to download.</p>' +
          '<div class="capture-links"><a class="btn btn-primary" href="' + GUIDE + '" target="_blank" rel="noopener">Download the Guide (PDF)</a>' +
          '<a class="btn btn-ghost" href="' + CHECK + '" target="_blank" rel="noopener">Download the Checklist (PDF)</a></div></div>';
        if (msg) { msg.className = 'capture-msg sr'; msg.textContent = 'Thanks — your guide is ready to download.'; }
      });
    });
  })();

  // ── Lead capture ──────────────────────────────────────────────────────────
  // Mirror every site form signup into the portal's Leads dashboard (in addition
  // to the FormSubmit email). Non-blocking: uses sendBeacon so it survives the
  // page navigation a native form submit causes.
  (function () {
    var API = 'https://app.sacredsamplingsolutions.com/api/lead';
    function ref() {
      try {
        var q = new URLSearchParams(location.search).get('ref');
        if (q) return q.trim().toUpperCase();
        var s = JSON.parse(localStorage.getItem('sss_ref') || 'null');
        return s && s.code ? s.code : '';
      } catch (e) { return ''; }
    }
    function send(p) {
      try {
        if (!p || (!p.email && !p.phone && !p.name)) return;
        if (!p.ref) p.ref = ref();
        if (!p.source) p.source = location.pathname;
        var body = JSON.stringify(p);
        if (navigator.sendBeacon) navigator.sendBeacon(API, new Blob([body], { type: 'text/plain' }));
        else fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: body, keepalive: true }).catch(function () {});
      } catch (e) {}
    }
    window.ssLead = send;

    function field(f, names) {
      for (var i = 0; i < names.length; i++) { var el = f.elements[names[i]]; if (el && el.value) return String(el.value).trim(); }
      return '';
    }
    function inferType(f) {
      var t = f.getAttribute('data-lead-type'); if (t) return t;
      var cls = f.className || '';
      if (/promo-form/.test(cls)) return 'welcome';
      if (/waitlist-form/.test(cls)) return 'notify';
      if (/affiliate/i.test(location.pathname)) return 'affiliate';
      return 'inquiry';
    }
    // Capture phase so it runs before a form's own handler, and for native forms
    // before the page unloads.
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f || !f.matches || !f.matches('form[data-lead-type], form[action*="formsubmit.co"]')) return;
      if (f.hasAttribute('data-no-lead')) return;   // form records its own lead (e.g. affiliate apply)
      send({
        type: inferType(f),
        name: field(f, ['name', 'Name']) || [field(f, ['first_name']), field(f, ['last_name'])].filter(Boolean).join(' '),
        email: field(f, ['email', 'Email', '_replyto']),
        phone: field(f, ['phone', 'Phone', 'tel']),
        message: field(f, ['message', 'Message', 'comments', 'notes', '_subject'])
      });
    }, true);
  })();

  // Single source of truth for the stated lab turnaround time.
  // Change it here once and every [data-turnaround] element updates.
  var TURNAROUND = '7–10 business days';
  [].forEach.call(document.querySelectorAll('[data-turnaround]'), function (el) {
    el.textContent = TURNAROUND;
  });

  // Theme toggle (persists for the session)
  var themeBtn = document.getElementById('themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var cur = root.getAttribute('data-theme');
      if (!cur) cur = matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light';
      root.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
    });
  }

  // Mobile nav
  var navToggle = document.getElementById('navToggle');
  var navLinks = document.getElementById('navLinks');
  if (navToggle && navLinks) {
    var headerEl = navToggle.closest('header');
    function menuIsOpen() { return navLinks.classList.contains('open'); }
    function openMenu() {
      navLinks.classList.add('open');
      navToggle.setAttribute('aria-expanded', 'true');
      document.body.classList.add('nav-open');      // lock background scroll
    }
    function closeMenu() {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('nav-open');
      // collapse any open accordion groups so the menu reopens in a clean state
      [].forEach.call(navLinks.querySelectorAll('.navgroup.open'), function (g) {
        g.classList.remove('open');
        var b = g.querySelector('.navgroup-btn'); if (b) b.setAttribute('aria-expanded', 'false');
      });
    }
    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      menuIsOpen() ? closeMenu() : openMenu();
    });
    // Close when a real navigation link is tapped.
    navLinks.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a[href]')) closeMenu();
    });
    // Close on tap outside the header (menu lives inside the header).
    document.addEventListener('click', function (e) {
      if (!menuIsOpen()) return;
      if (headerEl && headerEl.contains(e.target)) return;
      closeMenu();
    });
    // Close on Escape.
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuIsOpen()) closeMenu();
    });
    // If the viewport grows to desktop while open, reset cleanly.
    window.addEventListener('resize', function () {
      if (menuIsOpen() && window.matchMedia('(min-width:981px)').matches) closeMenu();
    });
    // Back/forward cache restore (bfcache) — never resurface a stuck-open menu.
    window.addEventListener('pageshow', function () { if (menuIsOpen()) closeMenu(); });
  }

  // Mega-menu — rebuild the header nav into grouped dropdowns (desktop) /
  // accordion (mobile). Injected here so every page shares one nav source.
  if (navLinks) {
    var MENU = [
      ['Shop Tests', [['All Tests', '/kits'], ['Drinking Water', '/kits#kits'], ['Indoor Air', '/kits#air'], ['Asbestos', '/kits#asbestos'], ['Surface Residue', '/kits#surface-residue'], ['Cosmetics', '/kits#cosmetics'], ['Lead & Dust', '/kits#lead-dust']]],
      ['What Should I Test?', [['Find My Test — 60-Second Quiz', '/quiz'], ['ZIP Code Lookup — What\'s Near You?', '/zip-lookup'], ['Private Well', '/well-water'], ['Older Home / Plumbing', '/older-home'], ['Buying a Home', '/buying-a-home'], ['Near Landfill / Airport / Industry', '/near-industry'], ['Renovating', '/renovating'], ['New Furniture / Chemical Odor', '/chemical-odor']]],
      ['How It Works', [['How It Works', '/#how'], ['Sample Reports', '/sample-report'], ['Laboratory & Methods', '/laboratory'], ['Shipping & Turnaround', '/shipping']]],
      ['Learn', [['Education Center', '/learn'], ['Water', '/learn-testing-home-water'], ['Indoor Air', '/learn-vocs'], ['Asbestos', '/learn-asbestos'], ['Test Strips vs. Lab Testing', '/learn/test-strips-vs-lab-testing'], ['News / Sacred Intel', '/learn']]],
      ['About', [['About Sacred', '/about'], ['Our Laboratory', '/laboratory'], ['For Professionals', '/professionals'], ['Contact', '/contact']]]
    ];
    var chev = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    var html = MENU.map(function (g, i) {
      var rightClass = (i >= MENU.length - 2) ? ' nav-right' : '';
      var items = g[1].map(function (it) { return '<a href="' + it[1] + '">' + it[0] + '</a>'; }).join('');
      return '<div class="navgroup' + rightClass + '">' +
        '<button type="button" class="navgroup-btn" aria-expanded="false" data-href="' + g[1][0][1] + '">' + g[0] + ' ' + chev + '</button>' +
        '<div class="navdrop">' + items + '</div></div>';
    }).join('');
    html += '<a class="nav-signin" href="https://app.sacredsamplingsolutions.com/login">My Results</a>';
    navLinks.innerHTML = html;

    // A device that can't hover (phones, tablets, touch laptops) must be able to
    // OPEN a dropdown by tapping — hover-only menus are unreachable there. So we
    // decide by hover capability, not screen width.
    function canHover() { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; }
    navLinks.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('.navgroup-btn');
      if (!btn) return;
      var wide = window.matchMedia('(min-width:981px)').matches;
      if (wide && canHover()) {
        // Mouse desktop: hover reveals the dropdown; a click goes to the section landing.
        var href = btn.getAttribute('data-href');
        if (href) window.location.href = href;
        return;
      }
      // Touch (any width) or narrow: tap toggles this group's dropdown.
      e.preventDefault();
      var group = btn.parentNode;
      var willOpen = !group.classList.contains('open');
      // At desktop width, keep only one dropdown open at a time.
      if (wide) {
        [].forEach.call(navLinks.querySelectorAll('.navgroup.open'), function (g) {
          if (g !== group) { g.classList.remove('open'); var gb = g.querySelector('.navgroup-btn'); if (gb) gb.setAttribute('aria-expanded', 'false'); }
        });
      }
      group.classList.toggle('open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    // Tap outside an open dropdown closes it (covers desktop-width touch, where
    // the whole nav bar is always visible rather than a toggled menu).
    document.addEventListener('click', function (e) {
      if (!navLinks.querySelector('.navgroup.open')) return;
      if (e.target.closest && e.target.closest('.navgroup')) return;
      [].forEach.call(navLinks.querySelectorAll('.navgroup.open'), function (g) {
        g.classList.remove('open'); var gb = g.querySelector('.navgroup-btn'); if (gb) gb.setAttribute('aria-expanded', 'false');
      });
    });

    // Header CTA: "Shop tests" is the dominant acquisition action; "Activate kit"
    // stays as a secondary customer-service action, and "My Results" lives in the
    // nav. (Finding the right test is under the "What Should I Test?" menu.)
    var headerCta = document.querySelector('header .nav-cta');
    if (headerCta) {
      [].forEach.call(headerCta.querySelectorAll('a.btn'), function (a) { a.remove(); });
      var activate = document.createElement('a');
      activate.className = 'btn btn-ghost btn-sm hide-sm';
      activate.href = 'https://app.sacredsamplingsolutions.com/sampleregistration';
      activate.textContent = 'Activate Kit';
      var shop = document.createElement('a');
      shop.className = 'btn btn-primary btn-sm';
      shop.href = '/kits';
      shop.textContent = 'Shop Tests';
      headerCta.insertBefore(activate, headerCta.firstChild);
      headerCta.insertBefore(shop, headerCta.firstChild);
    }
  }

  // Help widget — a floating "Questions?" button that opens a panel of common
  // questions (tap to reveal the answer) with a "request a call" option.
  (function () {
    if (/\/checkout$/.test(location.pathname.replace(/\.html$/, ''))) return; // not during checkout
    if (document.querySelector('.help-fab')) return;

    var FAQ = [
      ['How does it work?', 'Order online, collect your sample at home in a few minutes, and mail it back in the prepaid pouch. Your accredited-lab report arrives by email. <a href="/#how">See the steps &rarr;</a>'],
      ['How long do results take?', 'Typically <b>7–10 business days</b> after the laboratory receives your sample.'],
      ['Is this a real laboratory?', 'Yes — samples are analyzed by an accredited partner lab (NYSDOH ELAP #11693) using EPA-referenced methods. <a href="/laboratory">Our laboratory &rarr;</a>'],
      ['Which test do I need?', 'Take the 60-second quiz and we’ll match you, or start from your situation. <a href="/quiz">Find my test &rarr;</a>'],
      ['Is it hard to collect the sample?', 'No — every kit includes simple, step-by-step instructions, and most samples take just a few minutes.'],
      ['What does shipping cost?', 'Return shipping is free — a prepaid label is in every kit. <a href="/shipping">Shipping policy &rarr;</a>'],
      ['Can I use results for real estate or a dispute?', 'Every sample carries a documented chain of custody. Requirements vary, so if you would like to confirm for your exact situation, <a href="mailto:support@sacredsamplingsolutions.com?subject=Using%20results%20for%20real%20estate%20or%20a%20dispute">message an expert here &rarr;</a>'],
      ['Do you sell filters or treatment?', 'No. We’re independent — we only test, so a result never doubles as a sales pitch.']
    ];

    var fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'help-fab';
    fab.setAttribute('aria-label', 'Questions? Open help');
    fab.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/><path d="M9.2 9.5a2.8 2.8 0 0 1 5.4 1c0 1.8-2.6 2.5-2.6 2.5"/><path d="M12 16.5h.01"/></svg><span class="help-fab-label">Questions?</span>';

    var panel = document.createElement('div');
    panel.className = 'help-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Help');
    panel.hidden = true;
    panel.innerHTML =
      '<div class="help-head"><div><b>How Can We Help?</b><span class="help-sub">Tap a question, send us a message, or request a call.</span></div>' +
      '<button type="button" class="help-x" aria-label="Close help">&times;</button></div>' +
      '<div class="help-body">' +
        '<div class="help-chat" hidden>' +
          '<div class="help-chatlog" aria-live="polite"><div class="hc-msg hc-bot">Hi! Ask me anything about our test kits, sampling or results timing. I&rsquo;ll answer right away, or connect you with our team.</div></div>' +
          '<form class="help-chatform" autocomplete="off"><input name="q" type="text" maxlength="1000" placeholder="Type your question…" aria-label="Your question"><button type="submit" class="btn btn-primary">Send</button></form>' +
          '<button type="button" class="help-human">Talk to a person instead &rarr;</button>' +
          '<div class="help-faqlead">Or tap a common question:</div>' +
        '</div>' +
        '<div class="help-faq">' +
        FAQ.map(function (q) {
          return '<div class="help-q"><button type="button" class="help-qbtn">' + q[0] +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>' +
            '<div class="help-a">' + q[1] + '</div></div>';
        }).join('') +
        '</div>' +
        '<form class="help-msgform" hidden novalidate>' +
          '<a class="help-back" href="#">&larr; Back to questions</a>' +
          '<p class="help-formlead">Send us your question &mdash; we&rsquo;ll reply by email.</p>' +
          '<input name="name" type="text" placeholder="Your name" autocomplete="name" required>' +
          '<input name="email" type="email" inputmode="email" placeholder="Email" autocomplete="email" required>' +
          '<textarea name="message" rows="4" placeholder="Your question" required maxlength="5000"></textarea>' +
          '<input name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true" class="help-hp">' +
          '<div class="help-err" hidden>Please add your name, a valid email and your question.</div>' +
          '<button type="submit" class="btn btn-primary btn-block">Send Message</button>' +
        '</form>' +
        '<form class="help-callform" hidden novalidate>' +
          '<a class="help-back" href="#">&larr; Back to questions</a>' +
          '<p class="help-formlead">Leave your number and a good time — we’ll call you back.</p>' +
          '<input name="name" type="text" placeholder="Your name" autocomplete="name" required>' +
          '<input name="phone" type="tel" inputmode="tel" placeholder="Phone number" autocomplete="tel" required>' +
          '<select name="time"><option value="">Best time to call…</option><option>Morning</option><option>Afternoon</option><option>Evening</option></select>' +
          '<input name="email" type="email" inputmode="email" placeholder="Email (optional)" autocomplete="email">' +
          '<div class="help-err" hidden>Please add your name and phone.</div>' +
          '<button type="submit" class="btn btn-primary btn-block">Request My Call</button>' +
        '</form>' +
      '</div>' +
      '<div class="help-foot"><button type="button" class="help-msgbtn">✉️ Send a Message</button><button type="button" class="help-callbtn">📞 Request a Call</button>' +
      '<a class="help-email" href="mailto:info@sacredsamplingsolutions.com">or email us</a></div>';

    document.body.appendChild(fab);
    document.body.appendChild(panel);

    var body = panel.querySelector('.help-body');
    var faq = panel.querySelector('.help-faq');
    var form = panel.querySelector('.help-callform');
    var mform = panel.querySelector('.help-msgform');
    var foot = panel.querySelector('.help-foot');
    var chat = panel.querySelector('.help-chat');
    var chatlog = panel.querySelector('.help-chatlog');
    var chatform = panel.querySelector('.help-chatform');
    var CHAT_API = 'https://app.sacredsamplingsolutions.com/api/chat';
    var chatMsgs = [], chatChecked = false, chatBusy = false, chatId = '';
    try { chatId = sessionStorage.getItem('sss_chat') || ''; } catch (x) {}
    if (!chatId) { chatId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('sss_chat', chatId); } catch (x) {} }
    function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function linkify(t) {
      return esc(t).replace(/(https?:\/\/[^\s<)]+[^\s<).,!?])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
        .replace(/\b(support@sacredsamplingsolutions\.com)\b/g, '<a href="mailto:$1">$1</a>').replace(/\n/g, '<br>');
    }
    function addMsg(role, html) {
      var d = document.createElement('div');
      d.className = 'hc-msg ' + (role === 'user' ? 'hc-user' : 'hc-bot');
      d.innerHTML = html; chatlog.appendChild(d); chatlog.scrollTop = chatlog.scrollHeight; return d;
    }
    function checkChat() {
      if (chatChecked) return; chatChecked = true;
      fetch(CHAT_API).then(function (r) { return r.json(); }).then(function (j) {
        if (j && j.enabled) { chat.hidden = false; panel.querySelector('.help-sub').textContent = 'Ask our assistant, tap a question, or reach a person.'; }
      }).catch(function () {});
    }
    function toHuman() {
      showView(mform);
      if (chatMsgs.length) {
        var lines = chatMsgs.slice(-8).map(function (m) { return (m.role === 'user' ? 'Me: ' : 'Assistant: ') + m.content; }).join('\n');
        mform.message.value = 'My question: \n\n--- Chat so far ---\n' + lines;
        mform.dataset.chat = chatId;
      }
    }
    panel.querySelector('.help-human').addEventListener('click', toHuman);
    chatlog.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.hc-handoff')) toHuman(); });
    chatform.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = chatform.q.value.trim();
      if (!q || chatBusy) return;
      chatBusy = true; chatform.q.value = '';
      foot.hidden = true;  // more room for the conversation; 'Talk to a person' stays available
      chatMsgs.push({ role: 'user', content: q });
      addMsg('user', esc(q));
      var typing = addMsg('bot', '<span class="hc-typing"><i></i><i></i><i></i></span>');
      fetch(CHAT_API, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ sessionId: chatId, messages: chatMsgs, page: location.pathname }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          if (!j || !j.ok) throw new Error((j && j.error) || 'offline');
          chatMsgs.push({ role: 'assistant', content: j.reply });
          typing.innerHTML = linkify(j.reply) + (j.handoff ? '<button type="button" class="hc-handoff">Talk to a person &rarr;</button>' : '');
          chatlog.scrollTop = chatlog.scrollHeight;
        })
        .catch(function (x) {
          chatMsgs.pop();
          typing.innerHTML = esc(x && x.message && x.message !== 'offline' && x.message !== 'Failed to fetch' ? x.message : 'Sorry, I can’t answer right now.') + '<button type="button" class="hc-handoff">Send our team a message &rarr;</button>';
        })
        .then(function () { chatBusy = false; });
    });

    var hideTimer = null;
    function open() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }  // cancel any pending hide (fixes rapid close→reopen)
      panel.hidden = false;
      checkChat();
      requestAnimationFrame(function () { panel.classList.add('open'); });
      fab.classList.add('is-open');
      fab.setAttribute('aria-expanded', 'true');
    }
    function close() {
      panel.classList.remove('open');
      fab.classList.remove('is-open');
      fab.setAttribute('aria-expanded', 'false');
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { panel.hidden = true; hideTimer = null; }, 220);
    }
    fab.setAttribute('aria-expanded', 'false');
    fab.addEventListener('click', function (e) {
      e.stopPropagation();
      panel.classList.contains('open') ? close() : open();
    });
    panel.querySelector('.help-x').addEventListener('click', close);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panel.classList.contains('open')) close(); });
    // Tap outside the panel (and not on the FAB) closes it.
    document.addEventListener('click', function (e) {
      if (!panel.classList.contains('open')) return;
      if (panel.contains(e.target) || fab.contains(e.target)) return;
      close();
    });

    // FAQ accordion
    faq.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('.help-qbtn');
      if (!btn) return;
      btn.parentNode.classList.toggle('open');
    });

    // Swap to the call-back form and back
    // Show one view at a time: the FAQ list (null), the call form, or the message form.
    function showView(which) {
      faq.hidden = !!which; foot.hidden = !!which;
      if (chatChecked && chat) chat.style.display = which ? 'none' : '';
      form.hidden = which !== form; mform.hidden = which !== mform;
      if (which) { var f = which.querySelector('input'); if (f) f.focus(); }
    }
    function showForm(on) { showView(on ? form : null); }
    panel.querySelector('.help-callbtn').addEventListener('click', function () { showView(form); });
    panel.querySelector('.help-msgbtn').addEventListener('click', function () { showView(mform); });
    [].forEach.call(panel.querySelectorAll('.help-back'), function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); showView(null); });
    });

    // "Send a Message" → Fulfillment → Messages in the portal (and an email to the owner).
    mform.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = mform.elements['name'].value.trim(), email = mform.email.value.trim(), msg = mform.message.value.trim();
      var err = mform.querySelector('.help-err');
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || msg.length < 2) { err.textContent = 'Please add your name, a valid email and your question.'; err.hidden = false; return; }
      err.hidden = true;
      var btn = mform.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Sending…';
      fetch('https://app.sacredsamplingsolutions.com/api/message', {
        method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ name: name, email: email, message: msg, website: mform.website.value, page: location.pathname, chatSessionId: mform.dataset.chat || undefined })
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error((res.j && res.j.error) || 'failed');
          try { localStorage.setItem('sss_lead', email); } catch (x) {}
          if (window.gtag) window.gtag('event', 'generate_lead', { event_label: 'message' });
          if (window.fbq) window.fbq('track', 'Lead', { content_name: 'message' });
          body.innerHTML = '<div class="help-done"><div class="help-done-ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></div>' +
            '<b>Thanks, ' + name.split(' ')[0].replace(/[<>&"]/g, '') + '!</b><p>Your message is in, and we emailed you a confirmation. We&rsquo;ll reply to you by email.</p></div>';
          foot.hidden = true;
        })
        .catch(function (x) {
          btn.disabled = false; btn.textContent = 'Send Message';
          err.innerHTML = (x && x.message && x.message !== 'failed' && x.message !== 'Failed to fetch' ? String(x.message).replace(/[<>&]/g, '') + ' ' : 'We couldn&rsquo;t send that. ') +
            'You can also email <a href="mailto:support@sacredsamplingsolutions.com">support@sacredsamplingsolutions.com</a>.';
          err.hidden = false;
        });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = form.elements['name'].value.trim(), phone = form.phone.value.trim();
      var err = form.querySelector('.help-err');
      if (!name || !phone) { err.hidden = false; return; }
      err.hidden = true;
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Sending…';
      fetch('https://formsubmit.co/ajax/info@sacredsamplingsolutions.com', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ _subject: 'Call-back request — ' + name, name: name, phone: phone, best_time: form.time.value, email: form.email.value.trim(), page: location.pathname })
      }).then(finish, finish);
      try { if (window.ssLead) window.ssLead({ type: 'callback', name: name, phone: phone, email: form.email.value.trim(), message: form.time && form.time.value ? ('Best time: ' + form.time.value) : '' }); } catch (e) {}
      if (window.gtag) window.gtag('event', 'generate_lead', { event_label: 'callback' });
      if (window.fbq) window.fbq('track', 'Lead', { content_name: 'callback' });
      function finish() {
        body.innerHTML = '<div class="help-done"><div class="help-done-ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></div>' +
          '<b>Thanks, ' + name.split(' ')[0] + '!</b><p>We’ll call you ' + (form.time.value ? form.time.value.toLowerCase() : 'shortly') + '. Talk soon.</p></div>';
        foot.hidden = true;
      }
    });
  })();

  // ── Shopping cart ────────────────────────────────────────────────────
  // Client-side cart (localStorage) + slide-out drawer + Stripe Checkout.
  // Add-to-cart buttons are the legacy per-kit "Buy now" links, upgraded in
  // place (see below). Prices shown here are display-only — /api/checkout
  // re-prices every line from its own server catalog before charging.
  (function () {
    var KEY = 'sss_cart', LEAD = 'sss_lead';
    function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
    function read() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
    function write(items) { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} render(); }
    function count() { return read().reduce(function (n, i) { return n + i.qty; }, 0); }
    function subtotalCents() { return read().reduce(function (n, i) { return n + i.price * i.qty; }, 0); }
    function money(cents) {
      return '$' + (cents / 100).toLocaleString('en-US', {
        minimumFractionDigits: (cents % 100 ? 2 : 0), maximumFractionDigits: 2
      });
    }
    function add(slug, name, price) {
      if (!slug || !(price > 0)) return;
      var items = read(), found = null;
      items.forEach(function (i) { if (i.slug === slug) found = i; });
      if (found) found.qty = Math.min(10, found.qty + 1);
      else items.push({ slug: slug, name: name, price: price, qty: 1 });
      write(items);
    }
    function setQty(slug, qty) {
      var items = read().map(function (i) {
        if (i.slug === slug) i.qty = Math.max(0, Math.min(10, qty));
        return i;
      }).filter(function (i) { return i.qty > 0; });
      write(items);
    }
    function removeItem(slug) { write(read().filter(function (i) { return i.slug !== slug; })); }

    // Clear the cart once the purchase completes (Stripe → /thank-you).
    if (/\/thank-you$/.test(location.pathname.replace(/\.html$/, ''))) {
      try { localStorage.removeItem(KEY); } catch (e) {}
    }

    // ── Header cart button ────────────────────────────────────────────
    var navCta = document.querySelector('header .nav-cta');
    var cartBtn = null;
    if (navCta) {
      cartBtn = document.createElement('button');
      cartBtn.type = 'button';
      cartBtn.className = 'cart-btn';
      cartBtn.id = 'cartBtn';
      cartBtn.setAttribute('aria-label', 'Open cart');
      cartBtn.setAttribute('aria-haspopup', 'dialog');
      cartBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M4 4h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h8.1a1.5 1.5 0 0 0 1.5-1.2L23 7H6"/>' +
        '<circle cx="10" cy="21" r="1"/><circle cx="19" cy="21" r="1"/></svg>' +
        '<span class="cart-count" hidden>0</span>';
      var toggle = navCta.querySelector('.nav-toggle');
      if (toggle) navCta.insertBefore(cartBtn, toggle);
      else navCta.appendChild(cartBtn);
      cartBtn.addEventListener('click', openDrawer);
    }

    // ── Drawer ────────────────────────────────────────────────────────
    var drawer = document.createElement('div');
    drawer.className = 'cart-drawer';
    drawer.id = 'cartDrawer';
    drawer.hidden = true;
    drawer.innerHTML =
      '<div class="cart-overlay" data-act="close"></div>' +
      '<aside class="cart-panel" role="dialog" aria-modal="true" aria-label="Your cart">' +
        '<div class="cart-head"><h2>Your Cart</h2>' +
        '<button type="button" class="cart-x" data-act="close" aria-label="Close cart">&times;</button></div>' +
        '<div class="cart-body"></div>' +
        '<div class="cart-foot">' +
          '<div class="cart-row"><span>Subtotal</span><b class="cart-sub-amt">$0</b></div>' +
          '<div class="cart-ship">✓ Free U.S. shipping &amp; prepaid return label</div>' +
          '<div class="cart-promo">Have a code? Enter <b>WELCOME10</b> at checkout for $10 off + free shipping on your first order.</div>' +
          '<input type="email" class="cart-email" inputmode="email" autocomplete="email" placeholder="Email for your receipt &amp; results">' +
          '<button type="button" class="btn btn-gold btn-lg cart-checkout">Checkout <span class="arrow">&rarr;</span></button>' +
          '<div class="cart-err" hidden></div>' +
          '<p class="cart-fine">Secure checkout on our site — card processing powered by Stripe.</p>' +
        '</div>' +
      '</aside>';
    document.body.appendChild(drawer);
    var body = drawer.querySelector('.cart-body');
    var subAmt = drawer.querySelector('.cart-sub-amt');
    var errEl = drawer.querySelector('.cart-err');
    var checkoutBtn = drawer.querySelector('.cart-checkout');
    var emailInput = drawer.querySelector('.cart-email');
    try { var savedLead = localStorage.getItem(LEAD); if (savedLead) emailInput.value = savedLead; } catch (e) {}

    var drawerHideTimer = null;
    function openDrawer() {
      if (drawerHideTimer) { clearTimeout(drawerHideTimer); drawerHideTimer = null; }  // cancel pending hide on reopen
      render();
      drawer.hidden = false;
      document.body.style.overflow = 'hidden';
      requestAnimationFrame(function () { drawer.classList.add('open'); });
    }
    function closeDrawer() {
      drawer.classList.remove('open');
      document.body.style.overflow = '';
      if (drawerHideTimer) clearTimeout(drawerHideTimer);
      drawerHideTimer = setTimeout(function () { drawer.hidden = true; drawerHideTimer = null; }, 260);
    }
    drawer.addEventListener('click', function (e) {
      var el = e.target.closest && e.target.closest('[data-act]');
      var act = el && el.getAttribute('data-act');
      if (act === 'close') { closeDrawer(); return; }
      var line = e.target.closest && e.target.closest('.cart-line');
      if (!line) return;
      var slug = line.getAttribute('data-slug');
      if (act === 'inc') setQty(slug, itemQty(slug) + 1);
      else if (act === 'dec') setQty(slug, itemQty(slug) - 1);
      else if (act === 'rm') removeItem(slug);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !drawer.hidden) closeDrawer();
    });
    function itemQty(slug) { var q = 0; read().forEach(function (i) { if (i.slug === slug) q = i.qty; }); return q; }

    function render() {
      var items = read(), n = count();
      if (cartBtn) {
        var badge = cartBtn.querySelector('.cart-count');
        badge.textContent = n;
        badge.hidden = n === 0;
        cartBtn.setAttribute('aria-label', n ? ('Open cart, ' + n + ' item' + (n === 1 ? '' : 's')) : 'Open cart');
      }
      subAmt.textContent = money(subtotalCents());
      if (!items.length) {
        body.innerHTML = '<div class="cart-empty"><p>Your cart is empty.</p>' +
          '<a class="btn btn-ghost" href="/kits" data-act="close">Browse Test Kits</a></div>';
        checkoutBtn.disabled = true;
        return;
      }
      checkoutBtn.disabled = false;
      body.innerHTML = items.map(function (i) {
        return '<div class="cart-line" data-slug="' + i.slug + '">' +
          '<div class="cart-line-main">' +
            '<a class="cart-line-name" href="/' + i.slug + '">' + i.name + '</a>' +
            '<div class="cart-line-price">' + money(i.price) + ' each</div>' +
          '</div>' +
          '<div class="cart-qty">' +
            '<button type="button" data-act="dec" aria-label="Decrease quantity">&minus;</button>' +
            '<span aria-live="polite">' + i.qty + '</span>' +
            '<button type="button" data-act="inc" aria-label="Increase quantity">+</button>' +
          '</div>' +
          '<button type="button" class="cart-line-rm" data-act="rm" aria-label="Remove ' + i.name + '">Remove</button>' +
        '</div>';
      }).join('');
    }

    function checkout() {
      var items = read();
      if (!items.length) return;
      var email = (emailInput.value || '').trim();
      if (email && validEmail(email)) { try { localStorage.setItem(LEAD, email); } catch (e) {} }
      if (window.gtag) window.gtag('event', 'begin_checkout', { currency: 'USD', value: subtotalCents() / 100 });
      if (window.fbq) window.fbq('track', 'InitiateCheckout');
      // Payment happens on our own /checkout page (embedded Stripe).
      window.location.href = '/checkout';
    }
    checkoutBtn.addEventListener('click', checkout);

    // ── Upgrade the legacy per-kit "Buy now" links into Add-to-cart ────
    // Every sellable kit page carries buy.stripe.com links; on a kit page
    // they all refer to that one kit, so slug/name/price come from the page.
    (function () {
      var slug = location.pathname.replace(/^\//, '').replace(/\.html$/, '');
      if (!/^kit-[a-z0-9-]+$/.test(slug)) return;
      var nameEl = document.querySelector('.page-hero h1');
      var amtEl = document.querySelector('.page-hero .price .amt');
      if (!nameEl || !amtEl) return;
      var name = nameEl.textContent.trim();
      var priceCents = Math.round(parseFloat(amtEl.textContent.replace(/[^0-9.]/g, '')) * 100);
      if (!(priceCents > 0)) return;
      [].forEach.call(document.querySelectorAll('a[href*="buy.stripe.com"], [data-addcart]'), function (a) {
        a.removeAttribute('href');
        a.setAttribute('role', 'button');
        a.style.cursor = 'pointer';
        a.innerHTML = 'Add to cart <span class="arrow">&rarr;</span>';
        a.addEventListener('click', function (e) {
          e.preventDefault();
          add(slug, name, priceCents);
          openDrawer();
        });
      });
    })();

    render();
    window.SSSCart = { add: add, open: openDrawer, count: count };
  })();

  // Waitlist confirmation (coming-soon kit pages)
  (function () {
    if (new URLSearchParams(location.search).get('waitlisted') !== '1') return;
    document.querySelectorAll('.waitlist-form').forEach(function (form) {
      var d = document.createElement('div');
      d.className = 'waitlist-done';
      d.innerHTML = '✓ You\'re on the list — we\'ll email you the moment this kit launches.';
      form.parentNode.replaceChild(d, form);
    });
  })();

  // Water Safety Guide + $10-off welcome popup — captures the email in the
  // background (AJAX, no page reload), then delivers the free guide and the
  // discount code. Shows once per visitor.
  (function () {
    var SEEN = 'sss_promo_seen', LEAD = 'sss_lead', CODE = 'WELCOME10';
    var HERO = '/assets/popup-hero.jpg';                  // glass-of-water lifestyle hero
    var GUIDE = '/assets/home-environmental-testing-guide.pdf'; // The Home Environmental Testing Guide (PDF)
    var MJ = 'https://15q4o.mjt.lu/wgt/15q4o/0yyg/subscribe?c=603a85a3'; // Mailjet list subscribe endpoint
    var path = location.pathname.replace(/\.html$/, '');
    // Don't interrupt checkout confirmation, the dedicated guide opt-in, the
    // unsubscribe page, or repeat visitors/leads.
    if (/\/(thank-you|home-safety-check|unsubscribed|checkout)$/.test(path)) return;
    var seen = false, lead = false;
    try { seen = !!localStorage.getItem(SEEN); lead = !!localStorage.getItem(LEAD); } catch (e) {}
    if (seen || lead) return;
    function mark() { try { localStorage.setItem(SEEN, '1'); } catch (e) {} }
    function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

    // Trust badges (icon + label), matching the lineup under the form.
    var BADGES = [
      ['<path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 3 4h8a3 3 0 0 0 3-4l-5-9V3"/><path d="M7 15h10"/>', 'Accredited Laboratory Analysis'],
      ['<rect x="3" y="7" width="18" height="13" rx="1.5"/><path d="M3 10h18M9 7V4h6v3"/>', 'Easy Mail-In Sample Collection'],
      ['<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', 'Easy-to-Understand Results'],
      ['<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>', 'EPA Method Testing']
    ];
    function badgesHtml() {
      return '<div class="promo-badges">' + BADGES.map(function (b) {
        return '<div class="promo-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + b[0] + '</svg><span>' + b[1] + '</span></div>';
      }).join('') + '</div>';
    }

    var shown = false;
    function show() {
      if (shown) return; shown = true; mark();
      var ov = document.createElement('div');
      ov.className = 'promo-pop';
      ov.innerHTML =
        '<div class="promo-card" role="dialog" aria-modal="true" aria-label="Free Water Safety Guide plus $10 off your first order">' +
        '<button type="button" class="promo-x" aria-label="Close">&times;</button>' +
        '<img class="promo-hero" src="' + HERO + '" alt="Sacred Sampling Solutions water test kit">' +
        '<div class="promo-body">' +
        '<h3>Concerned About PFAS, Lead, or Well Water?</h3>' +
        '<p class="promo-sub">Get our <b>free Home Water Safety Guide</b> plus <b>$10 off + free shipping</b> on your first laboratory water test.</p>' +
        '<p class="promo-mini">Learn what to test for, how often to test, and how to understand your results.</p>' +
        '<form class="promo-form" novalidate>' +
        '<input type="email" name="email" inputmode="email" autocomplete="email" placeholder="Enter your email address" aria-label="Email" required>' +
        '<button type="submit" class="btn btn-gold">Get My Guide + $10 Off <span class="arrow">&rarr;</span></button>' +
        '<div class="promo-err" hidden>Please enter a valid email.</div>' +
        '</form>' +
        badgesHtml() +
        '<p class="promo-fine">No spam. Just water safety insights and your exclusive discount.</p>' +
        '</div>' +
        '</div>';
      document.body.appendChild(ov);
      var input = ov.querySelector('input[name=email]');
      var err = ov.querySelector('.promo-err');
      function close() { ov.remove(); }
      ov.querySelector('.promo-x').addEventListener('click', close);
      ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
      ov.querySelector('.promo-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var email = input.value.trim();
        if (!validEmail(email)) { err.hidden = false; input.focus(); return; }
        try { localStorage.setItem(LEAD, email); } catch (x) {}
        // Add the subscriber to Mailjet (fire-and-forget; text/plain avoids a
        // CORS preflight, response is opaque — we optimistically continue).
        try {
          fetch(MJ, {
            method: 'POST', mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ Email: email, Fields: [] })
          }).catch(function () {});
        } catch (x) {}
        // Also alert the owner (info@) of the new guide signup.
        try {
          fetch('https://formsubmit.co/ajax/info@sacredsamplingsolutions.com', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ _subject: 'New guide signup — ' + email, event: 'Water Safety Guide popup signup', email: email, page: location.href })
          }).catch(function () {});
        } catch (x) {}
        try { if (window.ssLead) window.ssLead({ type: 'welcome', email: email, message: 'Water Safety Guide + $10 welcome popup' }); } catch (x) {}
        if (window.gtag) window.gtag('event', 'generate_lead', { currency: 'USD', value: 25 });
        if (window.fbq) window.fbq('track', 'Lead');
        ov.querySelector('.promo-body').innerHTML =
          '<span class="eyebrow">You\'re in</span>' +
          '<h3>Your Guide Is Ready &mdash; and Here\'s Your $10 Code</h3>' +
          '<div class="promo-code">' + CODE + '</div>' +
          '<p class="promo-sub">Apply <b>' + CODE + '</b> at checkout for <b>$10 off + free shipping</b> on your first water test.</p>' +
          '<a class="btn btn-gold" href="' + GUIDE + '" target="_blank" rel="noopener">Download My Water Safety Guide <span class="arrow">&rarr;</span></a>' +
          '<a class="promo-shop" href="/kits#kits">Shop Water Kits &rarr;</a>';
        ov.querySelector('.promo-x') && ov.querySelector('.promo-x').addEventListener('click', close);
      });
    }

    // Trigger: after 15s, or on exit-intent (mouse leaves toward the top), whichever comes first.
    var t = setTimeout(show, 15000);
    document.addEventListener('mouseout', function onOut(e) {
      if (!e.relatedTarget && e.clientY <= 0) { clearTimeout(t); document.removeEventListener('mouseout', onOut); show(); }
    });
  })();

  // Mobile sticky purchase bar on product (kit) pages.
  // Appears once the hero Buy CTA scrolls out of view; hides at the footer.
  // CSS hides it entirely on desktop (min-width:821px), so it never affects
  // desktop behavior.
  (function () {
    var path = location.pathname.replace(/\.html$/, '');
    if (!/\/kit-[a-z0-9-]+$/.test(path)) return;               // product pages only
    var heroBtn = document.querySelector('.page-hero a[href*="buy.stripe.com"], .page-hero [data-addcart]');
    var nameEl = document.querySelector('.page-hero h1');
    var priceEl = document.querySelector('.page-hero .price .amt');
    var footer = document.querySelector('footer');
    if (!heroBtn || !nameEl || !priceEl) return;               // sellable kits only (skip coming-soon)
    if (!('IntersectionObserver' in window)) return;

    var fullName = nameEl.textContent.trim();
    var name = fullName.replace(/\s+Kit$/i, '');       // abbreviate: drop trailing "Kit"
    var price = priceEl.textContent.trim();
    var slug = path.replace(/^\//, '');
    var priceCents = Math.round(parseFloat(price.replace(/[^0-9.]/g, '')) * 100);

    var bar = document.createElement('div');
    bar.className = 'buybar';
    bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML =
      '<div class="buybar-info">' +
      '<div class="buybar-name">' + name + '</div>' +
      '<div class="buybar-price">' + price + '</div>' +
      '</div>' +
      '<button type="button" class="buybar-btn" tabindex="-1" aria-label="Add ' + name + ' kit to cart — ' + price + '">Add to cart</button>';
    document.body.appendChild(bar);
    var btn = bar.querySelector('.buybar-btn');
    btn.addEventListener('click', function () {
      if (window.SSSCart) { window.SSSCart.add(slug, fullName, priceCents); window.SSSCart.open(); }
    });

    var past = false, atFooter = false;
    function update() {
      var show = past && !atFooter;
      bar.classList.toggle('show', show);
      bar.setAttribute('aria-hidden', show ? 'false' : 'true');
      btn.tabIndex = show ? 0 : -1;
    }
    var anchor = document.querySelector('.page-hero .hero-cta') || heroBtn;
    new IntersectionObserver(function (es) {
      es.forEach(function (e) { past = !e.isIntersecting && e.boundingClientRect.top < 0; });
      update();
    }, { threshold: 0 }).observe(anchor);
    if (footer) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { atFooter = e.isIntersecting; });
        update();
      }, { threshold: 0 }).observe(footer);
    }
  })();

  // ── ZIP Code Lookup — "What's in your water?" ────────────────────────
  // Reads a small per-prefix shard (site/data/zip/<first3>.json) for the entered
  // ZIP, plus one meta file (site/data/zip-meta.json), and shows the documented
  // area-level environmental screening for that ZIP with the right kit to start
  // with. Screening only — never a claim about an individual home.
  (function () {
    var form = document.getElementById('zipForm');
    var results = document.getElementById('zipResults');
    if (!form || !results) return;                 // only on /zip-lookup
    var input = document.getElementById('zipInput');
    var countEl = document.getElementById('zipCount');
    var META = null, metaLoading = null;
    var shardCache = {};                            // zip3 -> {zip:rec}

    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
      });
    }

    function loadMeta() {
      if (META) return Promise.resolve(META);
      if (metaLoading) return metaLoading;
      metaLoading = fetch('/data/zip-meta.json').then(function (r) { return r.json(); })
        .then(function (j) {
          META = j;
          if (countEl && j.count) countEl.textContent = j.count.toLocaleString() + ' U.S. ZIP codes in our screening database.';
          return j;
        }).catch(function () { return null; });
      return metaLoading;
    }
    loadMeta();

    function loadShard(zip3) {
      if (shardCache[zip3]) return Promise.resolve(shardCache[zip3]);
      return fetch('/data/zip/' + zip3 + '.json').then(function (r) {
        return r.ok ? r.json() : {};
      }).then(function (j) { shardCache[zip3] = j; return j; }).catch(function () { return {}; });
    }

    // Coverage → badge class (data confidence, not alarm).
    function covClass(c) {
      c = (c || '').toLowerCase();
      if (c === 'strong') return 'high';
      if (c === 'moderate') return 'mod';
      return 'ok';
    }
    function statRow(rec) {
      var stats = [];
      if (rec.ex > 0) stats.push([rec.ex, 'within your ZIP']);
      if (rec.n10 > 0) stats.push([rec.n10, 'within 10 miles']);
      if (rec.n25 > 0) stats.push([rec.n25, 'within 25 miles']);
      if (rec.cty > 0) stats.push([rec.cty, 'in your county']);
      if (!stats.length) return '';
      return '<div class="zip-stats">' + stats.map(function (s) {
        return '<div class="zip-stat"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>';
      }).join('') + '</div>';
    }

    function nearestCard(rec) {
      var nd = rec.nd || {};
      if (!nd.c && !nd.con) return '';
      var place = [nd.c, nd.s].filter(Boolean).join(', ');
      var dist = (nd.d || nd.d === 0) ? (' &middot; ' + esc(nd.d) + ' mi away') : '';
      return '<div class="zip-fact"><h4>Nearest Documented Record</h4>' +
        '<p><b>' + esc(nd.con || 'Environmental record') + '</b>' + (place ? ' near ' + esc(place) : '') + dist + '.' +
        (nd.ctx ? ' ' + esc(nd.ctx) + '.' : '') + (nd.src ? ' <span class="zip-muted">Source: ' + esc(nd.src) + '</span>' : '') + '</p></div>';
    }

    // --- Contaminant prioritization + education -----------------------------
    // Display-only grouping and priority (PFAS > VOCs > existing). The source
    // records in /data/zip are never modified; this reshapes how they're shown.
    var VOC_SET = { 'Industrial VOCs': 1, 'Chlorinated Solvents': 1, 'TCP': 1 }; // water VOCs covered by EPA 524.2
    var DIOXANE = '1,4-Dioxane';

    // "PFAS [NEAR (11.2mi)]; Lead [ZIP]" -> [{name,scope,dist}]
    function parseConcerns(ac) {
      return String(ac || '').split(';').map(function (s) { return s.trim(); }).filter(Boolean).map(function (p) {
        var m = p.match(/^(.*?)\s*\[\s*([A-Za-z]+)(?:\s*\(([\d.]+)\s*mi\))?/);
        if (m) return { name: m[1].trim(), scope: m[2].toUpperCase(), dist: m[3] ? parseFloat(m[3]) : null };
        return { name: p.replace(/\s*\[[^\]]*\]\s*/g, '').trim(), scope: '', dist: null };
      }).filter(function (c) { return c.name; });
    }
    // Within the lookup's search area (ZIP / NEAR / COUNTY). DISTANT entries are
    // far-away artifacts and are never treated as nearby.
    function inArea(c) { return c.scope !== 'DISTANT'; }
    function nearestOf(list) {
      var best = null;
      list.forEach(function (c) {
        var d = (c.scope === 'ZIP') ? 0 : (c.dist == null ? 999 : c.dist);
        if (best === null || d < best._d) { best = c; best._d = d; }
      });
      return best;
    }
    function distPhrase(c) {
      if (!c) return '';
      if (c.scope === 'ZIP') return 'within this ZIP code';
      if (c.dist != null) return 'approximately ' + c.dist + ' miles from this ZIP code';
      if (c.scope === 'COUNTY') return 'within your county';
      return 'in the surrounding area';
    }
    // Pick the display primary concern by priority, from real records only.
    function choosePrimary(rec) {
      var cons = parseConcerns(rec.ac).filter(inArea);
      var pfas = cons.filter(function (c) { return c.name === 'PFAS'; });
      if (pfas.length) return { key: 'pfas', label: 'PFAS (Forever Chemicals)', edu: 'pfas', near: nearestOf(pfas), kit: 'kit-pfas' };
      var vocs = cons.filter(function (c) { return VOC_SET[c.name] || c.name === DIOXANE; });
      if (vocs.length) {
        var coverable = vocs.some(function (c) { return VOC_SET[c.name]; });
        return { key: 'voc', label: 'Volatile Organic Compounds (VOCs)', edu: (coverable ? 'voc' : 'dioxane'),
          near: nearestOf(vocs), kit: 'kit-comprehensive' }; // VOC panel includes 1,4-dioxane
      }
      var ndist = (rec.nd && (rec.nd.d || rec.nd.d === 0)) ? { scope: '', dist: rec.nd.d } : null;
      return { key: 'other', label: rec.pc, edu: EDU_KEY[rec.pc] || null, near: ndist,
        kit: (/Nitrate/i.test(rec.pc || '') ? 'kit-essentials' : rec.kit), useAb: true };
    }
    function primaryDetail(primary, rec) {
      if (primary.key === 'pfas') {
        return 'Public environmental records identify PFAS-related contamination concerns in surrounding communities. ' +
          (primary.near ? ('The nearest documented record is ' + distPhrase(primary.near) + '. ') : '') +
          'These records do not establish that PFAS is present in your home&rsquo;s drinking water.';
      }
      if (primary.key === 'voc') {
        return 'Public environmental records identify VOC-related contamination concerns in surrounding communities. ' +
          (primary.near ? ('The nearest documented record is ' + distPhrase(primary.near) + '. ') : '') +
          'These records do not establish that VOCs are present in your home&rsquo;s drinking water.';
      }
      return rec.ab ? esc(rec.ab) : '';
    }

    // Concern name -> display category (dedup + sort happen in conceptChips).
    function catOf(name) {
      if (name === 'PFAS') return { key: 'pfas', label: 'PFAS', edu: 'pfas' };
      if (VOC_SET[name] || name === DIOXANE) {
        return { key: 'voc', label: (name === DIOXANE ? 'VOCs & Related Chemicals (1,4-Dioxane)' : 'VOCs & Related Chemicals'),
          edu: (name === DIOXANE ? 'dioxane' : 'voc') };
      }
      return { key: 'other:' + name, label: name, edu: EDU_KEY[name] || null };
    }
    function conceptChips(rec) {
      var cons = parseConcerns(rec.ac).filter(inArea);
      if (!cons.length) return '';
      var seen = {}, cats = [];
      cons.forEach(function (c) {
        var cat = catOf(c.name);
        if (seen[cat.key]) {
          // A coverable VOC alongside dioxane widens the label back to the group.
          if (cat.key === 'voc' && c.name !== DIOXANE) { seen[cat.key].label = 'VOCs & Related Chemicals'; seen[cat.key].edu = 'voc'; }
          return;
        }
        seen[cat.key] = cat; cats.push(cat);
      });
      cats.sort(function (a, b) {
        var r = { pfas: 0, voc: 1 };
        return (r[a.key] == null ? 2 : r[a.key]) - (r[b.key] == null ? 2 : r[b.key]);
      });
      return cats.map(function (cat) {
        if (cat.edu && EDU[cat.edu]) {
          return '<button type="button" class="zip-chip zip-chip-btn" data-edu="' + esc(cat.edu) + '">' +
            esc(cat.label) + ' <span class="zip-i" aria-hidden="true">&#9432;</span></button>';
        }
        return '<span class="zip-chip">' + esc(cat.label) + '</span>';
      }).join('');
    }

    // Recommended-kit card for a specific slug (verified to analyze the concern).
    function kitCardFor(slug) {
      var kit = (META && META.kits && META.kits[slug]) || {};
      var name = kit.name || 'Recommended test';
      var href = '/' + slug;
      if (kit.buy && kit.price) {
        return '<div class="zip-kit">' +
          '<div class="zip-kit-tag">Recommended Starting Point</div>' +
          '<div class="zip-kit-row">' +
            '<div><div class="zip-kit-name">' + esc(name) + '</div>' +
            '<div class="zip-kit-price">$' + kit.price + '</div></div>' +
            '<button type="button" class="btn btn-gold" data-zipbuy="' + esc(slug) + '" data-zipname="' + esc(name) + '" data-zipprice="' + kit.price + '">Add to Cart <span class="arrow">&rarr;</span></button>' +
          '</div>' +
          '<a class="zip-kit-learn" href="' + href + '">See What This Kit Covers &rarr;</a>' +
        '</div>';
      }
      return '<div class="zip-kit">' +
        '<div class="zip-kit-tag">Recommended Starting Point</div>' +
        '<div class="zip-kit-row">' +
          '<div><div class="zip-kit-name">' + esc(name) + '</div>' +
          '<div class="zip-kit-price muted">See Kit Page</div></div>' +
          '<a class="btn btn-gold" href="' + href + '">View the ' + esc(name) + ' <span class="arrow">&rarr;</span></a>' +
        '</div>' +
      '</div>';
    }
    // Contaminants none of our kits analyze: offer a special order instead of a
    // kit that doesn't actually test for them.
    var SPECIAL = {
      'Atrazine': 1, 'Chromium-6': 1, 'Radionuclides': 1, 'Perchlorate': 1, 'Cyanotoxins': 1,
      'Cyanotoxins + Red Tide': 1, '6PPD-quinone': 1, 'Dioxin legacy': 1, 'Legacy Pesticides': 1,
      'Agricultural Pesticides': 1, 'PCBs': 1, 'Creosote + PAHs': 1
    };
    var SUPPORT = 'support@sacredsamplingsolutions.com';
    function specialOrderHref(concern, zip) {
      var body = 'Hi Sacred Sampling team,\n\nI\'d like to request a special test' + (concern ? ' for: ' + concern : '.') + '\n' +
        (zip ? 'ZIP code: ' + zip + '\n' : '') +
        'Sample type (drinking water / well water / air / surface / material): \nAnything else we should know: \n\nName: \nPhone: \n';
      return 'mailto:' + SUPPORT + '?subject=' + encodeURIComponent('Special order request' + (concern ? ' \u2014 ' + concern : '')) +
        '&body=' + encodeURIComponent(body);
    }
    function specialOrderCard(concern, zip) {
      return '<div class="zip-kit zip-kit-neutral">' +
        '<div class="zip-kit-tag">Special Order</div>' +
        '<p class="zip-muted">None of our standard kits analyze ' + esc(concern) + '. We can often arrange the right laboratory test as a special order &mdash; send us a quick note and we&rsquo;ll reply with options and pricing.</p>' +
        '<a class="btn btn-gold" href="' + specialOrderHref(concern, zip) + '">Request a Special Order <span class="arrow">&rarr;</span></a>' +
        '<p class="zip-muted" style="margin-top:8px;font-size:.8rem">Or email <a href="mailto:' + SUPPORT + '">' + SUPPORT + '</a></p>' +
      '</div>';
    }
    function kitBlock(primary, rec, zip) {
      if (primary.key === 'other' && SPECIAL[rec.pc]) return specialOrderCard(rec.pc, zip);
      var slug = (primary.key === 'other') ? (/Nitrate/i.test(rec.pc || '') ? 'kit-essentials' : rec.kit) : primary.kit;
      if (!slug) return specialOrderCard(primary.label || rec.pc, zip);
      return kitCardFor(slug) +
        '<p class="zip-special">Testing for something we don&rsquo;t list? <a href="' + specialOrderHref('', zip) + '">Request a special order</a></p>';
    }

    // Educational content (customer-facing). Sources: U.S. EPA, CDC/ATSDR and
    // state environmental agencies. Kept factual and non-alarmist; only kits that
    // actually analyze the contaminant are linked.
    var EDU = {
      pfas: { t: 'PFAS (Forever Chemicals)',
        what: 'Per- and polyfluoroalkyl substances (PFAS) are a large family of manufactured chemicals used since the 1940s for their water-, grease- and stain-resistant properties. Common examples include PFOA and PFOS.',
        src: 'Firefighting foam (AFFF) used at airports and military bases, industrial manufacturing and metal plating, and consumer goods such as non-stick cookware, stain-resistant fabrics and some food packaging.',
        why: 'PFAS break down extremely slowly in the environment and the body, which is why they are called "forever chemicals." In 2024 the U.S. EPA set enforceable national drinking-water limits for several PFAS, including PFOA and PFOS at 4 parts per trillion.',
        path: 'PFAS dissolve readily in water and move easily through soil into groundwater, where they can reach private wells and public water supplies.',
        test: { txt: 'Our PFAS Kit measures a 25-compound PFAS panel in drinking water by LC-MS/MS (EPA Methods 533 / 537.1), down to parts per trillion.', kit: 'kit-pfas' },
        ref: 'U.S. EPA; CDC/ATSDR' },
      voc: { t: 'Volatile Organic Compounds (VOCs)',
        what: 'VOCs are carbon-based chemicals that evaporate easily at room temperature. In groundwater the most common are chlorinated solvents such as trichloroethylene (TCE) and tetrachloroethylene (PCE), along with benzene, vinyl chloride and the fuel additive MTBE.',
        src: 'Dry cleaners, metal degreasing and manufacturing, gas stations and underground fuel tanks, and historic industrial waste disposal.',
        why: 'Several VOCs — including benzene, vinyl chloride and TCE — are regulated by the EPA in drinking water because of health concerns from elevated, long-term exposure. Because they evaporate, VOCs in water can also enter indoor air during showering.',
        path: 'VOCs leak from spills, underground tanks and industrial sites into soil and groundwater, where they can migrate toward wells and water-supply sources.',
        test: { txt: 'Our Comprehensive Kit analyzes drinking water for VOCs by GC-MS (EPA Method 524.2), including benzene, vinyl chloride, TCE, PCE, MTBE and 1,4-dioxane — alongside metals, chloride and fluoride.', kit: 'kit-comprehensive' },
        ref: 'U.S. EPA; CDC/ATSDR' },
      dioxane: { t: 'VOCs & Related Chemicals (1,4-Dioxane)',
        what: '1,4-Dioxane is a synthetic industrial chemical. Although technically a volatile organic compound, it behaves very differently from typical VOCs — it dissolves completely in water and does not cling to soil.',
        src: 'Historically used as a stabilizer for chlorinated solvents and as a trace byproduct in some detergents, cosmetics and manufacturing. It is often found alongside older solvent plumes.',
        why: '1,4-Dioxane is an emerging drinking-water concern. The U.S. EPA classifies it as a likely human carcinogen at elevated, long-term exposure, several states have set their own guidance levels, and it is difficult to remove with conventional water treatment.',
        path: 'Because it mixes fully with water and resists breakdown, 1,4-dioxane can travel long distances in groundwater — often farther than the solvent plumes it accompanies.',
        test: { txt: 'Our Comprehensive Kit includes 1,4-dioxane in its VOC drinking-water panel, alongside benzene, vinyl chloride, TCE, PCE, MTBE, metals, chloride and fluoride.', kit: 'kit-comprehensive' },
        ref: 'U.S. EPA; state environmental agencies' },
      nitrate: { t: 'Nitrate',
        what: 'Nitrate is a nitrogen compound present naturally at low levels, but it reaches drinking water mainly through human activity.',
        src: 'Agricultural fertilizers, animal manure, and septic systems.',
        why: 'High nitrate is a particular concern for infants under six months, in whom it can interfere with the blood&rsquo;s ability to carry oxygen ("blue baby syndrome"). The EPA drinking-water limit is 10 mg/L (as nitrate-nitrogen). Private wells are not required to be tested, so owners should check periodically.',
        path: 'Nitrate dissolves easily and leaches through soil into groundwater, especially in agricultural areas and near septic systems.',
        test: { txt: 'Our Essentials Kit measures nitrate along with total coliform bacteria, E. coli, pH and hardness — a solid baseline for private wells.', kit: 'kit-essentials' },
        ref: 'U.S. EPA; CDC' },
      lead: { t: 'Lead',
        what: 'Lead is a toxic metal. Unlike most contaminants it usually does not come from the water source itself, but from the plumbing between the water main and your tap.',
        src: 'Lead service lines, older lead solder, and some brass fixtures. Corrosive water can dissolve lead from these materials.',
        why: 'There is no known safe level of lead exposure for children, and it can affect development. The EPA action level is 15 µg/L and the health goal is zero. Because lead comes from your own plumbing, only a test at your tap can tell you your level.',
        path: 'Lead enters water as it sits in and passes through lead-containing pipes, solder and fixtures — so levels vary from tap to tap and with how long water has been standing.',
        test: { txt: 'Our Heavy Metals Kit measures lead along with arsenic, copper, mercury and other heavy metals in drinking water by ICP-MS (EPA Method 200.8).', kit: 'kit-heavy-metals' },
        ref: 'U.S. EPA; CDC' },
      arsenic: { t: 'Arsenic',
        what: 'Arsenic is a naturally occurring element found in rocks and soil. In many regions it dissolves into groundwater with no industrial source at all.',
        src: 'Mostly natural bedrock geology — notably parts of New England, the Upper Midwest and the Southwest. It can also come from legacy pesticides and some industrial activity.',
        why: 'Long-term exposure to elevated arsenic is associated with health risks, which is why the EPA sets a drinking-water limit of 10 µg/L. Private wells in arsenic-prone geology are a common source of elevated levels.',
        path: 'Arsenic leaches naturally from bedrock into groundwater, so levels depend heavily on local geology and well depth.',
        test: { txt: 'Our Heavy Metals Kit measures arsenic along with lead, copper, mercury and other heavy metals in drinking water by ICP-MS (EPA Method 200.8).', kit: 'kit-heavy-metals' },
        ref: 'U.S. EPA; CDC/ATSDR' },
      radon: { t: 'Radon',
        what: 'Radon is a naturally occurring radioactive gas with no color or odor, produced by the breakdown of uranium in soil and rock.',
        src: 'Natural bedrock. It enters homes mainly as soil gas through foundations, and can also be dissolved in well water.',
        why: 'Radon in indoor air is the second-leading cause of lung cancer in the United States (EPA), and the EPA recommends every home be tested. Radon released from water is a smaller, additional pathway.',
        path: 'Radon gas seeps from soil into basements and lower levels; in groundwater it can be released into indoor air when water is used.',
        test: { txt: 'Our Radon Kit screens indoor air for radon — the EPA-recommended first step for every home.', kit: 'kit-radon' },
        ref: 'U.S. EPA' },
      chromium6: { t: 'Chromium-6',
        what: 'Hexavalent chromium (chromium-6) is a form of the metal chromium. The other common form, chromium-3, is an essential nutrient, but chromium-6 is more toxic.',
        src: 'Industrial uses such as metal plating, stainless-steel production and cooling-tower treatment. It can also occur naturally in some geology.',
        why: 'Chromium-6 in drinking water is an area of active regulation. The EPA currently sets a limit for total chromium (100 µg/L), and some states have additional chromium-6 guidance; elevated long-term exposure raises health concerns.',
        path: 'It dissolves in water and moves through groundwater from industrial discharge sites or natural mineral deposits.',
        test: { txt: 'Our Heavy Metals Kit measures total chromium by ICP-MS. Note: measuring chromium-6 specifically requires a separate speciated method (EPA 218.6).', kit: 'kit-heavy-metals' },
        ref: 'U.S. EPA; state agencies' },
      manganese: { t: 'Manganese',
        what: 'Manganese is a naturally occurring metal and an essential nutrient at low levels, but it can be a nuisance and a health consideration at higher concentrations in water.',
        src: 'Natural — it dissolves from soil and rock into groundwater, and is common in well water.',
        why: 'High manganese can stain fixtures and laundry and give water a metallic taste. The EPA has both a health advisory and a secondary (aesthetic) level, and infants may be more sensitive to very high levels.',
        path: 'Manganese leaches naturally from bedrock into groundwater, so well water is the usual source.',
        test: { txt: 'Our Heavy Metals Kit measures manganese along with other heavy metals by ICP-MS (EPA Method 200.8).', kit: 'kit-heavy-metals' },
        ref: 'U.S. EPA' }
    };
    // Concern name (as stored) -> educational key.
    var EDU_KEY = {
      'PFAS': 'pfas',
      'Industrial VOCs': 'voc', 'Chlorinated Solvents': 'voc', 'TCP': 'voc', '1,4-Dioxane': 'dioxane',
      'Nitrate': 'nitrate', 'Atrazine + Nitrate': 'nitrate',
      'Lead': 'lead', 'Arsenic': 'arsenic', 'Radon': 'radon', 'Chromium-6': 'chromium6', 'Manganese': 'manganese'
    };

    function eduSec(h, b) { return '<div class="edu-sec"><h4>' + esc(h) + '</h4><p>' + b + '</p></div>'; }
    function eduHtml(k) {
      var d = EDU[k]; if (!d) return '';
      var test = d.test || {};
      var cta = test.kit ? '<a class="btn btn-primary edu-cta" href="/' + esc(test.kit) + '">View Testing Options <span class="arrow">&rarr;</span></a>' : '';
      return '<div class="edu-head"><span class="edu-eyebrow">Environmental concern</span><h3 id="eduTitle">' + esc(d.t) + '</h3></div>' +
        eduSec('What is it?', d.what) +
        eduSec('Where does it come from?', d.src) +
        eduSec('Why does it matter?', d.why) +
        eduSec('How can it get into drinking water?', d.path) +
        '<div class="edu-sec"><h4>How Can I Test for It?</h4><p>' + (test.txt || '') + '</p>' + cta +
          '<p class="edu-special">Need a test we don&rsquo;t list? <a href="' + specialOrderHref(d.t, '') + '">Request a special order</a></p></div>' +
        (d.ref ? '<p class="edu-ref">Sources: ' + esc(d.ref) + '</p>' : '');
    }
    var eduEl = null;
    function ensureModal() {
      if (eduEl) return eduEl;
      eduEl = document.createElement('div');
      eduEl.className = 'edu-ov'; eduEl.hidden = true;
      eduEl.setAttribute('role', 'dialog'); eduEl.setAttribute('aria-modal', 'true'); eduEl.setAttribute('aria-labelledby', 'eduTitle');
      eduEl.innerHTML = '<div class="edu-card"><button type="button" class="edu-close" aria-label="Close">&times;</button><div class="edu-body"></div></div>';
      document.body.appendChild(eduEl);
      function close() { eduEl.hidden = true; document.body.style.overflow = ''; }
      eduEl.addEventListener('click', function (e) { if (e.target === eduEl || e.target.closest('.edu-close')) close(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !eduEl.hidden) close(); });
      return eduEl;
    }
    function openEdu(k) {
      if (!EDU[k]) return;
      var el = ensureModal();
      el.querySelector('.edu-body').innerHTML = eduHtml(k);
      el.hidden = false; document.body.style.overflow = 'hidden';
      var c = el.querySelector('.edu-close'); if (c) c.focus();
      if (window.gtag) window.gtag('event', 'edu_open', { contaminant: k });
    }
    // One delegated handler for every contaminant tag / heading (results is reused).
    results.addEventListener('click', function (e) {
      var el = e.target.closest('[data-edu]');
      if (el) { e.preventDefault(); openEdu(el.getAttribute('data-edu')); }
    });

    function render(zip, rec) {
      var place = [rec.c, rec.s].filter(Boolean).join(', ');
      var headline = (META && META.headlines && META.headlines[rec.h]) || 'Environmental screening for your ZIP.';
      var primary = choosePrimary(rec);
      results.innerHTML =
        '<div class="zip-card reveal in">' +
          '<div class="zip-card-head">' +
            '<div>' +
              '<span class="eyebrow">ZIP ' + esc(zip) + '</span>' +
              '<h2>' + esc(place) + (rec.co ? ' &middot; ' + esc(rec.co) + ' County' : '') + '</h2>' +
            '</div>' +
            '<div class="zip-signal">' +
              '<span class="zip-signal-label">Data Coverage</span>' +
              '<b class="zip-cov ' + covClass(rec.cov) + '">' + esc(rec.cov || 'Limited') + '</b>' +
            '</div>' +
          '</div>' +

          '<div class="zip-alert">' + esc(headline) + '</div>' +

          '<div class="zip-primary">' +
            '<span class="zip-primary-tag">Primary concern' + (rec.pce ? ' &middot; ' + esc(rec.pce) : '') + '</span>' +
            ((primary.edu && EDU[primary.edu])
              ? '<button type="button" class="zip-primary-name zip-primary-btn" data-edu="' + esc(primary.edu) + '">' + esc(primary.label || rec.pc || 'General screening') + ' <span class="zip-i" aria-hidden="true">&#9432;</span></button>'
              : '<div class="zip-primary-name">' + esc(primary.label || rec.pc || 'General screening') + '</div>') +
            '<p class="zip-primary-detail">' + primaryDetail(primary, rec) + '</p>' +
          '</div>' +

          statRow(rec) +

          (function () { var ch = conceptChips(rec); return ch ? '<div class="zip-fact"><h4>Environmental Concerns Identified Nearby</h4><div class="zip-chips">' + ch + '</div></div>' : ''; })() +
          nearestCard(rec) +

          '<div class="zip-source-toggle">' +
            '<span>Your water comes from:</span>' +
            '<div class="zip-seg" role="group" aria-label="Water source">' +
              '<button type="button" class="zip-seg-btn is-on" data-src="city">City / Municipal</button>' +
              '<button type="button" class="zip-seg-btn" data-src="well">Private Well</button>' +
            '</div>' +
            '<p class="zip-source-note" id="zipSrcNote"></p>' +
          '</div>' +

          kitBlock(primary, rec, zip) +

          ((META && META.universal) ? '<div class="zip-fact"><h4>Worth Testing Almost Anywhere</h4><p class="zip-muted">' + esc(META.universal) + '</p></div>' : '') +
          '<p class="zip-disc">' + esc((META && META.disclaimer) || 'Screening uses public environmental records; it does not confirm what is in your home. Only a laboratory test of a sample from your property can do that.') + '</p>' +

          '<div class="zip-report">' +
            '<div><b>Want this in writing?</b><span>Email me my area profile and a checklist of what to test.</span></div>' +
            '<form class="zip-report-form" novalidate>' +
              '<input type="email" name="email" inputmode="email" autocomplete="email" placeholder="you@email.com" aria-label="Email" required>' +
              '<button type="submit" class="btn btn-primary">Email My Profile</button>' +
              '<span class="zip-report-msg" hidden></span>' +
            '</form>' +
          '</div>' +
        '</div>';

      results.hidden = false;

      var note = document.getElementById('zipSrcNote');
      function setNote(kind) {
        note.textContent = kind === 'well'
          ? 'Private wells aren’t regulated or treated by a utility, so testing at the tap is the only way to know what’s there. A well owner should also check bacteria and nitrate at least once a year.'
          : 'Municipal water is treated and monitored at the plant, but lead and other contaminants can still be picked up between the plant and your tap. Testing at your own tap is the only way to know what reaches your glass.';
      }
      setNote('city');
      [].forEach.call(results.querySelectorAll('.zip-seg-btn'), function (b) {
        b.addEventListener('click', function () {
          results.querySelectorAll('.zip-seg-btn').forEach(function (x) { x.classList.remove('is-on'); });
          b.classList.add('is-on');
          setNote(b.getAttribute('data-src'));
        });
      });

      var buy = results.querySelector('[data-zipbuy]');
      if (buy) buy.addEventListener('click', function () {
        var cents = Math.round(parseFloat(buy.getAttribute('data-zipprice')) * 100);
        if (window.SSSCart) { window.SSSCart.add(buy.getAttribute('data-zipbuy'), buy.getAttribute('data-zipname'), cents); window.SSSCart.open(); }
      });

      var rform = results.querySelector('.zip-report-form');
      if (rform) rform.addEventListener('submit', function (e) {
        e.preventDefault();
        var em = (rform.elements['email'].value || '').trim();
        var msg = rform.querySelector('.zip-report-msg');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { msg.hidden = false; msg.textContent = 'Please enter a valid email.'; return; }
        var btn = rform.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
        msg.hidden = true;
        fetch('/api/zip-report', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: em, zip: zip, area: place, primary_concern: rec.pc })
        }).then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (j) {
            if (j && j.ok) {
              try { localStorage.setItem('sss_lead', em); } catch (x) {}
              if (window.gtag) window.gtag('event', 'generate_lead', { currency: 'USD', value: 0 });
              rform.innerHTML = '<div class="zip-report-done">✓ On its way — check your inbox (and spam, just in case). Ready to test? <a href="/kits#kits">Shop Kits →</a></div>';
            } else {
              if (btn) { btn.disabled = false; btn.textContent = 'Email my profile'; }
              msg.hidden = false; msg.textContent = 'Sorry — that didn’t go through. Please try again or email info@sacredsamplingsolutions.com.';
            }
          })
          .catch(function () {
            if (btn) { btn.disabled = false; btn.textContent = 'Email my profile'; }
            msg.hidden = false; msg.textContent = 'Sorry — network error. Please try again.';
          });
      });

      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (window.gtag) window.gtag('event', 'zip_lookup', { zip: zip, primary_concern: rec.pc });
    }

    function notFound(zip) {
      results.innerHTML =
        '<div class="zip-card zip-card-empty reveal in">' +
          '<h2>We Don’t Have Area Data for ' + esc(zip) + ' yet.</h2>' +
          '<p>That doesn’t mean your area is clear &mdash; it just means we don’t have a public-record match to show. The surest answer is always a laboratory test of your own water.</p>' +
          '<div class="hero-cta"><a class="btn btn-gold btn-lg" href="/quiz">Find My Test <span class="arrow">&rarr;</span></a>' +
          '<a class="btn btn-ghost btn-lg" href="/kits">Browse All Kits</a></div>' +
        '</div>';
      results.hidden = false;
      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function lookup() {
      var raw = (input.value || '').replace(/[^0-9]/g, '');
      if (raw.length < 5) { input.focus(); return; }
      var zip = raw.slice(0, 5);
      results.hidden = false;
      results.innerHTML = '<div class="zip-card zip-loading">Checking public records for ' + esc(zip) + '…</div>';
      Promise.all([loadMeta(), loadShard(zip.slice(0, 3))]).then(function (arr) {
        var shard = arr[1] || {};
        var rec = shard[zip];
        if (rec) render(zip, rec); else notFound(zip);
      }).catch(function () {
        results.innerHTML = '<div class="zip-card zip-loading">Sorry &mdash; the lookup is unavailable right now. Please try again.</div>';
      });
    }

    form.addEventListener('submit', function (e) { e.preventDefault(); lookup(); });
    input.addEventListener('input', function () { input.value = input.value.replace(/[^0-9]/g, '').slice(0, 5); });

    // Deep link: /zip-lookup?zip=90210 runs the search on load.
    var qz = new URLSearchParams(location.search).get('zip');
    if (qz) { input.value = qz.replace(/[^0-9]/g, '').slice(0, 5); lookup(); }
  })();

  // Reveal on scroll
  var els = [].slice.call(document.querySelectorAll('.reveal'));
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    els.forEach(function (el) { if (!el.classList.contains('in')) io.observe(el); });
  } else {
    els.forEach(function (el) { el.classList.add('in'); });
  }
})();
