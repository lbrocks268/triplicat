/* Shared UI code of the analysis pages: SVG plots, downloads, small DOM helpers. Needs stats.js. */
(function(){
  'use strict';
  var TK = window.TK;

  // ---------- Colours ----------
  // Grey comes last: it also marks groups that are not in the figure. More than ten series repeat the colours dashed.
  var LIGHT = { bg: '#ffffff', text: '#15171c', faint: '#6f7383', grid: '#e6e3da', axis: '#b9b4a6',
                series: ['#2747f5', '#0f9d7a', '#e0672b', '#a23bd6', '#b8930a', '#d6336c', '#3a8fb7', '#7a3b12', '#6cae12', '#6b7280'] };
  var DARK  = { bg: 'transparent', text: '#eef0f5', faint: '#8b91a3', grid: '#262a36', axis: '#474d5e',
                series: ['#8ea1ff', '#3fdcb2', '#ff9a62', '#c58cff', '#f0cf4a', '#ff7aa5', '#6cc5ee', '#b0713f', '#9be23a', '#a3a9b8'] };
  function isDark(){
    var t = document.documentElement.getAttribute('data-theme');
    return t ? t === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function screenPalette(){ var p = isDark() ? DARK : LIGHT, q = {}; for(var k in p) q[k] = p[k]; if(!isDark()) q.bg = 'transparent'; return q; }
  // Series colour on screen, so tables and plate maps can match the plot
  function seriesColor(i){ var p = screenPalette().series; return p[(i || 0) % p.length]; }
  function mutedColor(){ return screenPalette().faint; }
  // Sentence for "could not read" warnings, pointing to the page's own email link for example files
  function exampleHint(){
    var a = document.querySelector('a.send-ex');
    return a ? ' If the file comes straight from your instrument, <a href="' + esc(a.getAttribute('href')) + '">send me an example</a>.' : '';
  }

  // ---------- Plot ----------
  function niceTicks(lo, hi, count){
    if(!(hi > lo)){ hi = lo + 1; }
    var raw = (hi - lo) / (count || 5), mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
    var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
    for(var v = a; v <= b + step * 1e-9; v += step) t.push(Number(v.toPrecision(12)));
    return t;
  }
  function esc(t){ return String(t).replace(/[&<>"]/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* spec: { xlabel, ylabel, series: [{ kind: 'points'|'line'|'band', x, y, y2 (band: upper edge), color (index), muted (grey),
             label, dash, width, hollow, opacity }],
             vlines: [{ x, color, label }], zeroX, zeroY, height, legend (show it even for one entry),
             legendPos: 'below' (default) | 'top left' | 'top right' | 'bottom left' | 'bottom right' | 'none', legendSize (font size),
             xmin, xmax (optional fixed x range; data outside are clipped and do not set the y range) } */
  var clipN = 0, ruler = null;
  function textWidth(t, size){
    if(!ruler) ruler = document.createElement('canvas').getContext('2d');
    ruler.font = size + 'px Helvetica, Arial, sans-serif';
    return ruler.measureText(t).width;
  }
  function plot(spec, pal){
    pal = pal || screenPalette();
    var seen = {}, items = [];
    spec.series.forEach(function(s){ if(s.label && s.kind !== 'band' && !seen[s.label]){ seen[s.label] = 1; items.push(s); } });
    var W = 720, L = 64, R = 18, pos = spec.legendPos || 'below', fs = spec.legendSize || 12.5, k = fs / 12.5, rowH = 18 * k;
    var showLeg = pos !== 'none' && (items.length > 1 || (spec.legend && items.length > 0)), below = showLeg && pos === 'below';
    // column width from the longest name, so long sample names never run into each other
    var cw = Math.max.apply(null, [0].concat(items.map(function(s){ return textWidth(s.label, fs); }))) + 43 * k;
    var ncol = Math.max(1, Math.min(items.length, Math.floor((W - L - R + 18 * k) / cw)));
    var LH = below ? Math.ceil(items.length / ncol) * rowH + 12 : 0;
    var T = spec.title ? 46 : 16, H = (spec.height || 420) + (spec.title ? 30 : 0) + LH, B = 52 + LH;
    var xlo = isFinite(spec.xmin) ? spec.xmin : -Infinity, xhi = isFinite(spec.xmax) ? spec.xmax : Infinity;
    if(!(xhi > xlo)){ xlo = -Infinity; xhi = Infinity; }
    var xs = [], ys = [];
    var collect = function(){
      xs = []; ys = [];
      spec.series.forEach(function(s){ s.x.forEach(function(v, i){
        if(!(v >= xlo && v <= xhi)) return;
        if(isFinite(v) && isFinite(s.y[i])){ xs.push(v); ys.push(s.y[i]); }
        if(s.y2 && isFinite(v) && isFinite(s.y2[i])) ys.push(s.y2[i]);
      }); });
    };
    collect();
    if(!xs.length && (isFinite(xlo) || isFinite(xhi))){ xlo = -Infinity; xhi = Infinity; collect(); }   // range misses all data: ignore it
    if(!xs.length) return '';
    var x0 = isFinite(xlo) ? xlo : Math.min.apply(null, xs), x1 = isFinite(xhi) ? xhi : Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if(spec.zeroX && !isFinite(xlo)) x0 = Math.min(0, x0);
    if(spec.zeroY) y0 = Math.min(0, y0);
    var xt = niceTicks(x0, x1, 6), yt = niceTicks(y0, y1 + (y1 - y0) * 0.04, 5);
    // a fixed end stays exactly where the user put it; ticks outside it are dropped
    x0 = isFinite(xlo) ? xlo : xt[0]; x1 = isFinite(xhi) ? xhi : xt[xt.length - 1];
    xt = xt.filter(function(v){ return v >= x0 - 1e-9 * Math.abs(x1 - x0) && v <= x1 + 1e-9 * Math.abs(x1 - x0); });
    y0 = yt[0]; y1 = yt[yt.length - 1];
    var clipId = 'tkclip' + (++clipN), po = '';
    var px = function(v){ return L + (v - x0) / (x1 - x0) * (W - L - R); };
    var py = function(v){ return H - B - (v - y0) / (y1 - y0) * (H - T - B); };
    var f = function(v){ return (Math.round(v * 100) / 100).toString(); };
    var font = 'font-family="Helvetica, Arial, sans-serif"';
    var o = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img"' +
      (pal.bg === 'transparent' ? ' data-zoom="' + [x0, x1, L, W - R, T, H - B, W].join(' ') + '"' : '') + '>';   // screen only, read by the drag zoom
    if(pal.bg !== 'transparent') o += '<rect width="' + W + '" height="' + H + '" fill="' + pal.bg + '"/>';
    yt.forEach(function(v){
      o += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + f(py(v)) + '" y2="' + f(py(v)) + '" stroke="' + pal.grid + '" stroke-width="1"/>' +
           '<text x="' + (L - 9) + '" y="' + f(py(v) + 4) + '" text-anchor="end" font-size="12.5" fill="' + pal.faint + '" ' + font + '>' + TK.sig(v, 6) + '</text>';
    });
    xt.forEach(function(v){
      o += '<line x1="' + f(px(v)) + '" x2="' + f(px(v)) + '" y1="' + (H - B) + '" y2="' + (H - B + 5) + '" stroke="' + pal.axis + '"/>' +
           '<text x="' + f(px(v)) + '" y="' + (H - B + 20) + '" text-anchor="middle" font-size="12.5" fill="' + pal.faint + '" ' + font + '>' + TK.sig(v, 6) + '</text>';
    });
    o += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="' + pal.axis + '"/>' +
         '<line x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + pal.axis + '"/>';
    o += '<defs><clipPath id="' + clipId + '"><rect x="' + L + '" y="' + (T - 2) + '" width="' + (W - L - R) + '" height="' + (H - B - T + 2) + '"/></clipPath></defs><g clip-path="url(#' + clipId + ')">';
    (spec.vlines || []).forEach(function(v){
      if(!isFinite(v.x) || v.x < x0 || v.x > x1) return;
      var c = pal.series[(v.color || 0) % pal.series.length];
      o += '<line x1="' + f(px(v.x)) + '" x2="' + f(px(v.x)) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + c + '" stroke-width="1.2" stroke-dasharray="4 4" opacity=".8"/>';
      if(v.label) o += '<text x="' + f(px(v.x) + 5) + '" y="' + (T + 12) + '" font-size="12" fill="' + c + '" ' + font + '>' + esc(v.label) + '</text>';
    });
    var colorOf = function(s){ return s.muted ? pal.faint : pal.series[(s.color || 0) % pal.series.length]; };
    var dashOf = function(s){ return s.dash || (!s.muted && (s.color || 0) >= pal.series.length ? '7 4' : ''); };
    spec.series.forEach(function(s){
      var c = colorOf(s);
      if(s.kind === 'band'){
        // filled area between y (lower edge) and y2 (upper edge), e.g. mean ± SD; gaps split it into pieces
        var seg = [], flush = function(){
          if(seg.length > 1) o += '<path d="M' + seg.map(function(i){ return f(px(s.x[i])) + ' ' + f(py(s.y2[i])); }).join(' L') +
            ' L' + seg.slice().reverse().map(function(i){ return f(px(s.x[i])) + ' ' + f(py(s.y[i])); }).join(' L') +
            ' Z" fill="' + c + '" stroke="none" opacity="' + (s.opacity || 0.18) + '"/>';
          seg = [];
        };
        for(var b = 0; b < s.x.length; b++){ if(isFinite(s.x[b]) && isFinite(s.y[b]) && isFinite(s.y2[b])) seg.push(b); else flush(); }
        flush();
      } else if(s.kind === 'line'){
        var d = '', pen = false;
        for(var i = 0; i < s.x.length; i++){
          if(!isFinite(s.x[i]) || !isFinite(s.y[i])){ pen = false; continue; }
          d += (pen ? 'L' : 'M') + f(px(s.x[i])) + ' ' + f(py(s.y[i])) + ' '; pen = true;
        }
        o += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + (s.width || 2.4) + '" stroke-linejoin="round" stroke-linecap="round"' +
             (dashOf(s) ? ' stroke-dasharray="' + dashOf(s) + '"' : '') + (s.opacity ? ' opacity="' + s.opacity + '"' : '') + '/>';
      } else {
        for(var k = 0; k < s.x.length; k++){
          // markers are not clipped (a point on the axis stays whole); points outside the x range are left out
          if(!isFinite(s.x[k]) || !isFinite(s.y[k]) || s.x[k] < x0 || s.x[k] > x1) continue;
          if(s.cross){
            var cx = px(s.x[k]), cy = py(s.y[k]), cr = (s.r || 4.2) * 0.9;
            po += '<path d="M' + f(cx - cr) + ' ' + f(cy - cr) + 'L' + f(cx + cr) + ' ' + f(cy + cr) + 'M' + f(cx - cr) + ' ' + f(cy + cr) + 'L' + f(cx + cr) + ' ' + f(cy - cr) + '" stroke="' + c + '" stroke-width="2" stroke-linecap="round"/>';
            continue;
          }
          po += '<circle cx="' + f(px(s.x[k])) + '" cy="' + f(py(s.y[k])) + '" r="' + (s.r || 4.2) + '" fill="' + (s.hollow ? (pal.bg === 'transparent' ? 'none' : pal.bg) : c) +
               '" stroke="' + c + '" stroke-width="1.8"' + (s.hollow ? '' : ' fill-opacity=".85"') + '/>';
        }
      }
    });
    o += '</g>' + po;
    o += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - LH - 10) + '" text-anchor="middle" font-size="13.5" fill="' + pal.text + '" ' + font + '>' + esc(spec.xlabel || '') + '</text>' +
         '<text transform="translate(16 ' + ((T + H - B) / 2) + ') rotate(-90)" text-anchor="middle" font-size="13.5" fill="' + pal.text + '" ' + font + '>' + esc(spec.ylabel || '') + '</text>';
    // Watermark of the free version. It sits in the margin so it never covers data.
    var brand = document.body.getAttribute('data-brand');
    if(brand && !spec.noMark) o += '<text x="' + (W - R) + '" y="' + (H - LH - 8) + '" text-anchor="end" font-size="10.5" fill="' + pal.faint + '" opacity=".85" ' + font + '>made with ' + esc(brand) + '</text>';
    if(spec.title) o += '<text x="' + ((L + W - R) / 2) + '" y="24" text-anchor="middle" font-size="16" font-weight="600" fill="' + pal.text + '" ' + font + '>' + esc(spec.title) + '</text>';
    // legend: centred under the figure (default), or in a corner of the plot area on a see-through box (it must not hide curves)
    if(showLeg){
      var lx0, ly;
      if(below){ lx0 = L + Math.max(0, (W - L - R - (ncol * cw - 18 * k)) / 2); ly = H - LH + 10 * k; }
      else {
        var bw = cw - 18 * k + 16, bh = items.length * rowH + 8;
        var bx = /left/.test(pos) ? L + 8 : W - R - 8 - bw, by = /top/.test(pos) ? T + 6 : H - B - 8 - bh;
        o += '<rect x="' + f(bx) + '" y="' + f(by) + '" width="' + f(bw) + '" height="' + f(bh) + '" rx="4" opacity=".5" ' +
             (pal.bg === 'transparent' ? 'style="fill:var(--surface)"' : 'fill="' + pal.bg + '"') + '/>';
        lx0 = bx + 8; ly = by + 4 + rowH / 2;
      }
      items.forEach(function(s, i){
        var c = colorOf(s), y = ly + (below ? Math.floor(i / ncol) : i) * rowH, lx = lx0 + (below ? (i % ncol) * cw : 0), m = lx + 9 * k, q = 4 * k;
        o += (s.kind === 'line'
          ? '<line x1="' + f(lx) + '" x2="' + f(lx + 18 * k) + '" y1="' + f(y) + '" y2="' + f(y) + '" stroke="' + c + '" stroke-width="2.4"' + (dashOf(s) ? ' stroke-dasharray="' + dashOf(s) + '"' : '') + '/>'
          : s.cross ? '<path d="M' + f(m - q) + ' ' + f(y - q) + 'L' + f(m + q) + ' ' + f(y + q) + 'M' + f(m - q) + ' ' + f(y + q) + 'L' + f(m + q) + ' ' + f(y - q) + '" stroke="' + c + '" stroke-width="2" stroke-linecap="round"/>'
          : '<circle cx="' + f(m) + '" cy="' + f(y) + '" r="' + f(q) + '" fill="' + (s.hollow ? 'none' : c) + '" stroke="' + c + '" stroke-width="1.8"/>') +
          '<text x="' + f(lx + 25 * k) + '" y="' + f(y + 4.2 * k) + '" font-size="' + fs + '" fill="' + pal.text + '" ' + font + '>' + esc(s.label) + '</text>';
      });
    }
    return o + '</svg>';
  }

  // Lets the user override title and axis labels. Empty field = default; the default is shown as placeholder.
  function applyLabels(spec, map){
    map = map || { title: 'f_title', x: 'f_x', y: 'f_y' };
    var set = function(id, key){
      var e = id && document.getElementById(id); if(!e) return;
      if(key !== 'title') e.placeholder = spec[key];
      var v = e.value.trim(); if(v) spec[key] = v;
    };
    set(map.title, 'title'); set(map.x, 'xlabel'); set(map.y, 'ylabel');
    var num = function(id){ var e = document.getElementById(id); return e ? TK.toNum(e.value, ';') : NaN; };
    var a = num('f_xmin'), b = num('f_xmax');
    if(isFinite(a)) spec.xmin = a;
    if(isFinite(b)) spec.xmax = b;
    var lp = document.getElementById('f_leg'), ls = document.getElementById('f_legsize');
    if(lp) spec.legendPos = lp.value;
    if(ls) spec.legendSize = Number(ls.value);
    return spec;
  }

  // ---------- Zoom ----------
  // The zoom only fills the fields "X axis from/to"; plot, export and "Remember my inputs" follow from those.
  function setRange(a, b){
    var e = document.getElementById('f_xmin'), g = document.getElementById('f_xmax'); if(!e || !g) return;
    e.value = a; g.value = b;
    g.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Drag across a figure to zoom into that x range, double-click for the whole range
  function wireZoom(){
    var z = null;
    var at = function(ev){ var r = z.svg.getBoundingClientRect(); return Math.min(z.r, Math.max(z.l, (ev.clientX - r.left) / r.width * z.w)); };
    var end = function(){ if(z && z.box) z.box.remove(); z = null; };
    document.addEventListener('pointerdown', function(ev){
      var svg = ev.target.closest ? ev.target.closest('svg[data-zoom]') : null;
      if(!svg || ev.button !== 0 || !ev.isPrimary) return;
      var d = svg.getAttribute('data-zoom').split(' ').map(Number);
      z = { svg: svg, x0: d[0], x1: d[1], l: d[2], r: d[3], t: d[4], b: d[5], w: d[6] };
      z.a = z.e = at(ev);
    });
    document.addEventListener('pointermove', function(ev){
      if(!z || !ev.isPrimary) return;
      z.e = at(ev);
      if(!z.box){
        if(Math.abs(z.e - z.a) < 4) return;
        z.box = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        z.box.setAttribute('class', 'zoombox'); z.box.setAttribute('y', z.t); z.box.setAttribute('height', z.b - z.t);
        z.svg.appendChild(z.box);
      }
      z.box.setAttribute('x', Math.min(z.a, z.e)); z.box.setAttribute('width', Math.abs(z.e - z.a));
    });
    document.addEventListener('pointerup', function(ev){
      if(!z || !ev.isPrimary) return;
      var q = z, lo = Math.min(q.a, q.e), hi = Math.max(q.a, q.e); end();
      if(hi - lo < 12) return;   // a click or a twitch, not a range
      var val = function(p){ return q.x0 + (p - q.l) / (q.r - q.l) * (q.x1 - q.x0); };
      var step = Math.pow(10, Math.floor(Math.log10(val(hi) - val(lo))) - 1);
      var rnd = function(v){ return String(Number((Math.round(v / step) * step).toPrecision(12))); };
      // an end dragged to the edge of the figure keeps its setting
      setRange(lo <= q.l ? el('f_xmin').value : rnd(val(lo)), hi >= q.r ? el('f_xmax').value : rnd(val(hi)));
    });
    document.addEventListener('pointercancel', end);
    document.addEventListener('keydown', function(ev){ if(ev.key === 'Escape') end(); });
    document.addEventListener('dblclick', function(ev){ if(ev.target.closest && ev.target.closest('svg[data-zoom]')) setRange('', ''); });
  }

  // ---------- Downloads ----------
  // File name for a download: the user's own name plus a suffix (which file it is), or the default if the field is empty
  function fileName(def, suffix){
    var e = document.getElementById('f_file');
    var v = (e ? e.value : '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '-').trim().replace(/\.(svg|png|csv|r)$/i, '').replace(/^[.\s]+|[.\s]+$/g, '');
    return v ? v + suffix : def;
  }
  function download(name, blob){
    var a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 500);
  }
  function downloadText(name, text, mime){ download(name, new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' })); }
  function downloadSVG(name, spec){ downloadText(name, plot(spec, LIGHT), 'image/svg+xml'); }
  function downloadPNG(name, spec){
    var svg = plot(spec, LIGHT), img = new Image(), scale = 3;
    img.onload = function(){
      var c = document.createElement('canvas'); c.width = img.width * scale; c.height = img.height * scale;
      var g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0);
      c.toBlob(function(b){ if(b) download(name, b); }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function csv(rows){
    return rows.map(function(r){ return r.map(function(c){ c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n') + '\n';
  }

  // ---------- Leaving out single readings ----------
  // The tables of wells or readings are open until the user closes one; that choice holds while the page is open.
  var gridOpen = true;
  document.addEventListener('toggle', function(e){ if(e.target && e.target.classList && e.target.classList.contains('pts')) gridOpen = e.target.open; }, true);
  // Keys of unticked checkboxes (data-pt). sync(shape) clears them when the data have a new shape (other file, demo).
  // Call it at load time, before wire(), so a click updates the set before the page reruns.
  function exclusions(){
    var ex = {}, shape = null;
    document.addEventListener('input', function(ev){
      var t = ev.target;
      if(t && t.type === 'checkbox' && t.hasAttribute('data-pt')){ if(t.checked) delete ex[t.getAttribute('data-pt')]; else ex[t.getAttribute('data-pt')] = 1; }
    });
    return { off: function(k){ return !!ex[k]; }, set: function(keys, off){ keys.forEach(function(k){ if(off) ex[k] = 1; else delete ex[k]; }); }, sync: function(k){ if(k !== shape){ ex = {}; shape = k; } } };
  }
  function check(key, off, text){
    return '<label class="pt' + (off ? ' off' : '') + '"><input type="checkbox" data-pt="' + esc(key) + '"' + (off ? '' : ' checked') + '>' + (text != null ? '<span>' + esc(text) + '</span>' : '') + '</label>';
  }
  function ptsBox(summary, inner){ return '<details class="more pts"' + (gridOpen ? ' open' : '') + '><summary>' + summary + '</summary>' + inner + '</details>'; }
  // Grid of readings: rows = levels, columns = replicates. rows: [{ label, cells: [{ key, text, off } or null] }]
  function pointGrid(title, head, rows){
    var nOff = 0;
    rows.forEach(function(r){ r.cells.forEach(function(c){ if(c && c.off) nOff++; }); });
    return ptsBox(title + (nOff ? ' (' + nOff + ' left out)' : '') + '. Untick a value to leave it out of the fit.',
      table(head, rows.map(function(r){ return [esc(r.label)].concat(r.cells.map(function(c){ return c ? check(c.key, c.off, c.text) : ''; })); }), 'pts'));
  }

  // ---------- DOM helpers ----------
  function el(id){ return document.getElementById(id); }
  function table(head, rows, cls){
    return '<div class="calc-scroll"><table class="calc-tbl ' + (cls || '') + '"><tr>' + head.map(function(h){ return '<th>' + h + '</th>'; }).join('') + '</tr>' +
      rows.map(function(r){ return '<tr>' + r.map(function(c){ return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
  }
  function notes(list){
    return list.map(function(n){ return '<div class="' + (n.warn ? 'calc-warn' : 'calc-note') + '">' + n.text + '</div>'; }).join('');
  }
  // ---------- Remembering inputs (opt-in) ----------
  // Only when the user ticks #remember: the inputs of the data card are kept in localStorage for this page,
  // nothing else. Unticking deletes them. Left-out wells and points are not kept.
  var MEM = 'triplicat-inputs:' + location.pathname, MEM_ON = 'triplicat-remember';
  function memFields(){
    return Array.prototype.slice.call(document.querySelectorAll('.tool-in input[id], .tool-in textarea[id], .tool-in select[id], .figbar select[id], .figbar input[id]'))
      .filter(function(e){ return e.type !== 'file' && e.id !== 'remember'; });
  }
  function memOn(){ try { return localStorage.getItem(MEM_ON) === '1'; } catch(e){ return false; } }
  function memSave(){
    if(!memOn()) return;
    var data = {};
    memFields().forEach(function(e){ data[e.id] = (e.type === 'radio' || e.type === 'checkbox') ? e.checked : e.value; });
    try { localStorage.setItem(MEM, JSON.stringify(data)); } catch(e){}
  }
  function memLoad(){
    var data = null;
    try { data = memOn() ? JSON.parse(localStorage.getItem(MEM) || 'null') : null; } catch(e){}
    if(!data) return null;
    memFields().forEach(function(e){
      if(!(e.id in data)) return;
      if(e.type === 'radio' || e.type === 'checkbox') e.checked = !!data[e.id]; else if(e.tagName !== 'SELECT') e.value = data[e.id];
    });
    return data;
  }
  function memClear(){ try { localStorage.removeItem(MEM_ON); for(var i = localStorage.length - 1; i >= 0; i--){ var k = localStorage.key(i); if(k && k.indexOf('triplicat-inputs:') === 0) localStorage.removeItem(k); } } catch(e){} }

  // Wires a page: recompute on every input, on theme change, file -> textarea, demo button.
  function wire(opts){
    var saveTimer = null;
    var run = function(){
      try { opts.run(); } catch(e){ console.error(e); if(opts.fail) opts.fail(e); }
      var bar = el('figbar');
      if(bar){
        bar.hidden = !document.querySelector('#out_plot svg');
        el('zoom_all').hidden = !(el('f_xmin').value.trim() || el('f_xmax').value.trim());
      }
      clearTimeout(saveTimer); saveTimer = setTimeout(memSave, 400);
    };
    var rem = el('remember');
    if(rem){
      rem.checked = memOn();
      rem.addEventListener('change', function(){
        if(rem.checked){ try { localStorage.setItem(MEM_ON, '1'); } catch(e){} memSave(); }
        else memClear();
      });
    }
    var saved = memLoad();
    // Fields marked data-norun (sample name in the plate editor, template name, file name) do not change the analysis,
    // so typing in them does not recompute. Typing in a data field recomputes once the typing pauses, so long plates do
    // not rerun the whole analysis on every key. Programmatic events (buttons, plate tabs, demo) still run at once.
    var typing = null;
    document.addEventListener('input', function(ev){
      var t = ev.target;
      if(t && t.closest && t.closest('[data-norun]')) return;
      clearTimeout(typing);
      if(ev.isTrusted && t && t.tagName === 'TEXTAREA'){ typing = setTimeout(run, 250); return; }
      run();
    });
    document.addEventListener('change', function(ev){
      var t = ev.target;
      if(t && t.type === 'file' && t.files && t.files[0]){
        var target = el(t.getAttribute('data-target')), r = new FileReader(), file = t.files[0];
        var done = function(text){ target.value = text; t.value = ''; run(); };
        var failed = function(e){ t.value = ''; var n = el('out_notes'); if(n) n.innerHTML = notes([{ warn: true, text: 'Could not open ' + esc(file.name) + ': ' + esc(e && e.message ? e.message : 'unknown error') }]); };
        if(/\.(xlsx|xlsm)$/i.test(file.name)){
          r.onload = function(){ window.TKXlsx.read(r.result).then(done, failed); };
          r.readAsArrayBuffer(file);
        } else if(/\.xls$/i.test(file.name)){
          failed(new Error('the old .xls format is not supported. Save the file as .xlsx or copy and paste the cells.'));
        } else {
          r.onload = function(){ done(String(r.result)); };
          r.readAsText(file);
        }
      }
    });
    // new margins around the Tm (thermal shift) apply on Enter or when leaving the field
    document.addEventListener('change', function(ev){
      if(/^f_tm(lo|hi)$/.test(ev.target.id) && opts.actions && opts.actions.zoomtm) opts.actions.zoomtm();
    });
    document.addEventListener('click', function(ev){
      var t = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if(!t) return;
      var act = t.getAttribute('data-act');
      if(act === 'demo'){ opts.demo(); run(); }
      else if(act === 'zoomall') setRange('', '');
      else if(act === 'clear'){ (t.getAttribute('data-target') || '').split(',').forEach(function(id){ if(el(id)) el(id).value = ''; }); run(); }
      else if(act === 'pro'){
        var box = el('pro'); box.hidden = !box.hidden;
        // Click counter (site.js): sends only the event name, and only if build.py sets an endpoint.
        if(!box.hidden && window.tcCount) window.tcCount('pro-' + (location.pathname.split('/').pop().replace('.html', '') || 'index'));
      }
      else if(opts.actions && opts.actions[act]) opts.actions[act]();
    });
    wireZoom();
    var th = el('theme'); if(th) th.addEventListener('click', function(){ setTimeout(run, 0); });
    if(window.matchMedia) try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', run); } catch(e){}
    run();
    if(saved){
      var again = false;
      memFields().forEach(function(e){ if(e.tagName === 'SELECT' && (e.id in saved) && e.value !== saved[e.id]){ e.value = saved[e.id]; again = true; } });
      if(again) run();
    }
  }

  window.TKUI = { plot: plot, downloadText: downloadText, downloadSVG: downloadSVG, downloadPNG: downloadPNG, csv: csv,
                  el: el, table: table, notes: notes, wire: wire, esc: esc, applyLabels: applyLabels, setRange: setRange, fileName: fileName,
                  exclusions: exclusions, check: check, ptsBox: ptsBox, pointGrid: pointGrid, seriesColor: seriesColor, mutedColor: mutedColor, exampleHint: exampleHint };
})();
