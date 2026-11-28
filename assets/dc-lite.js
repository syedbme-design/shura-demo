/* dc-lite: a small renderer for the Shura design demo.
 * Renders a <template id="dc"> using values from a Component class (renderVals),
 * supporting {{holes}}, <sc-for list as>, <sc-if value>, and onClick / onInput / onChange handlers.
 * Re-renders on setState and patches the page in place so typing keeps focus. */
(function () {
  "use strict";

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch) {
      const next = typeof patch === "function" ? patch(this.state, this.props) : patch;
      this.state = Object.assign({}, this.state, next);
      schedule(this);
    }
    forceUpdate() { schedule(this); }
  }
  window.DCLogic = DCLogic;

  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  const EVENTS = { onclick: "click", oninput: "input", onchange: "change", onsubmit: "submit", onkeydown: "keydown" };

  function lookup(path, scope) {
    path = path.trim();
    if (path === "true") return true;
    if (path === "false") return false;
    if (path === "null") return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^(['"]).*\1$/.test(path)) return path.slice(1, -1);
    let cur = scope;
    for (const part of path.split(".")) {
      if (cur == null) return undefined;
      cur = cur[part];
    }
    return cur;
  }
  const text = (v) => (v == null || v === false ? "" : String(v));
  const interp = (s, scope) => s.replace(HOLE, (_, p) => text(lookup(p, scope)));

  // Build a fresh DOM fragment from template nodes.
  function build(nodes, scope, out) {
    for (const n of nodes) {
      if (n.nodeType === 3) { out.push(document.createTextNode(interp(n.nodeValue, scope))); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (tag === "sc-for") {
        const list = lookup(n.getAttribute("list").replace(HOLE, "$1"), scope) || [];
        const as = n.getAttribute("as") || "item";
        Array.from(list).forEach((item, i) => build(n.childNodes, Object.assign(Object.create(scope), { [as]: item, $index: i }), out));
        continue;
      }
      if (tag === "sc-if") {
        const v = lookup(n.getAttribute("value").replace(HOLE, "$1"), scope);
        if (v) build(n.childNodes, scope, out);
        continue;
      }
      if (tag === "helmet") continue;
      const el = n.cloneNode(false);
      for (const a of Array.from(n.attributes)) {
        const name = a.name;
        if (name.startsWith("hint-")) { el.removeAttribute(name); continue; }
        if (EVENTS[name]) {
          el.removeAttribute(name);
          const m = WHOLE.exec(a.value);
          const fn = m ? lookup(m[1], scope) : null;
          if (typeof fn === "function") (el.__dc || (el.__dc = {}))[EVENTS[name]] = fn;
          continue;
        }
        if (!a.value.includes("{{")) continue;
        const m = WHOLE.exec(a.value);
        if (m) {
          const v = lookup(m[1], scope);
          if (v === false || v == null) el.removeAttribute(name);
          else if (v === true) el.setAttribute(name, name === "aria-pressed" || name === "aria-expanded" || name.startsWith("aria-") ? "true" : "");
          else el.setAttribute(name, String(v));
        } else el.setAttribute(name, interp(a.value, scope));
      }
      const kids = [];
      build((tag === "template" ? n.content : n).childNodes, scope, kids);
      for (const k of kids) el.appendChild(k);
      out.push(el);
    }
    return out;
  }

  // Patch the live DOM to match freshly built nodes (by position), keeping focus and caret.
  function sameKind(a, b) { return a.nodeType === b.nodeType && (a.nodeType !== 1 || a.tagName === b.tagName); }
  function patch(parent, fresh) {
    const live = Array.from(parent.childNodes);
    fresh.forEach((f, i) => {
      const l = live[i];
      if (!l) { parent.appendChild(f); return; }
      if (!sameKind(l, f)) { parent.replaceChild(f, l); return; }
      if (l.nodeType === 3) { if (l.nodeValue !== f.nodeValue) l.nodeValue = f.nodeValue; return; }
      for (const a of Array.from(l.attributes)) if (!f.hasAttribute(a.name)) l.removeAttribute(a.name);
      for (const a of Array.from(f.attributes)) if (l.getAttribute(a.name) !== a.value) l.setAttribute(a.name, a.value);
      l.__dc = f.__dc;
      if ((l.tagName === "INPUT" || l.tagName === "TEXTAREA") && f.hasAttribute("value")) {
        const v = f.getAttribute("value");
        if (l.value !== v) l.value = v;
      }
      if (l.tagName === "INPUT" && (l.type === "checkbox" || l.type === "radio")) l.checked = f.hasAttribute("checked");
      if (l.tagName === "TEXTAREA") return; // text content is the value
      patch(l, Array.from(f.childNodes));
    });
    for (let i = live.length - 1; i >= fresh.length; i--) parent.removeChild(live[i]);
  }

  let root, tpl, comp, pending = false;
  function render() {
    pending = false;
    const vals = comp.renderVals();
    patch(root, build(tpl.content.childNodes, vals, []));
  }
  function schedule() { if (!pending && root) { pending = true; Promise.resolve().then(render); } }

  function dispatch(e) {
    let n = e.target;
    while (n && n !== root.parentNode) {
      const h = n.__dc && n.__dc[e.type];
      if (h) { if (e.type === "click" && n.tagName === "A" && !n.getAttribute("href")) e.preventDefault(); h(e); return; }
      n = n.parentNode;
    }
  }

  function start() {
    tpl = document.getElementById("dc");
    const code = document.getElementById("dc-logic").textContent;
    const Component = new Function("DCLogic", code + "\n;return Component;")(DCLogic);
    comp = new Component({});
    root = document.getElementById("dc-root");
    for (const t of ["click", "input", "change", "keydown", "submit"]) root.addEventListener(t, dispatch);
    render();
    if (typeof comp.componentDidMount === "function") comp.componentDidMount();
    window.addEventListener("pagehide", () => { if (typeof comp.componentWillUnmount === "function") comp.componentWillUnmount(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
