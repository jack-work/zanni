"use strict";

class FakeNode {
  constructor(tag, ns) {
    this.tagName = tag.toUpperCase();
    this.ns = ns || null;
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.dataset = {};
    this.attrs = {};
    this.children = [];
    this.listeners = {};
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith("data-")) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k) { return this.attrs[k] ?? null; }
  appendChild(child) {
    if (child && child.tagName === "FRAGMENT") {
      child.children.forEach(c => { c.parentNode = this; this.children.push(c); });
    } else if (child) {
      child.parentNode = this;
      this.children.push(child);
    }
    return child;
  }
  append(...kids) { kids.forEach(k => this.appendChild(k)); }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  insertBefore(node, ref) {
    const idx = this.children.indexOf(ref);
    const items = node.tagName === "FRAGMENT" ? node.children : [node];
    if (idx < 0) this.children.push(...items);
    else this.children.splice(idx, 0, ...items);
  }
  get firstChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    return child;
  }
  remove() {}
  querySelector(sel) {
    if (sel === ".z2-empty") return this.children.find(c => c.className === "z2-empty") || null;
    return null;
  }
  addEventListener(ev, fn) { (this.listeners[ev] ??= []).push(fn); }
  click() { (this.listeners.click || []).forEach(fn => fn()); }
}

global.document = {
  createElement: tag => new FakeNode(tag),
  createElementNS: (ns, tag) => new FakeNode(tag, ns),
  createDocumentFragment: () => new FakeNode("fragment")
};

module.exports = { FakeNode };
