(() => {
  const own = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { own.call(this, id); } catch {} };
  let at;
  window.finger = (type, x, y) => {
    if (type === 'down') at = document.elementFromPoint(x, y);
    const target = at.isConnected ? at : document.querySelector('.ordine-viewport');
    target.dispatchEvent(new PointerEvent('pointer' + type, { pointerId: 11, pointerType: 'touch', isPrimary: true, button: type === 'move' ? -1 : 0, buttons: type === 'up' ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
    const e = new Event({ down: 'touchstart', move: 'touchmove', up: 'touchend' }[type], { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: type === 'up' ? [] : [{ identifier: 11, clientX: x, clientY: y, target }] });
    target.dispatchEvent(e);
  };
})();
