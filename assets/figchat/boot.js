(function () {
  'use strict';
  var host = document.getElementById('app');
  var A = window.figaroAria;
  var store = host.getAttribute('data-store') || 'local';
  // figaro-forms >= 0.26: the gateway serves JSON-RPC on /rpc only; behind the site's /chat prefix that is /chat/rpc.
  var rpc = host.getAttribute('data-rpc') || '/chat/rpc';
  var client = new A.AriaClient({
    dial: A.webSocketDial({ url: function () { return A.endpointUrl(rpc); }, credential: A.edgeSession() }),
    pageBytes: 24000
  });
  var stores = {};
  stores[store] = client;
  host.replaceChildren();
  window.figchat.mount(host, { stores: stores, store: store, speech: window.figchatSpeech.gateway({ url: host.getAttribute('data-audio') || '/audio' }) });
}());
