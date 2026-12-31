import http.server
import socketserver
import socket
import sys
import threading

port, front, zones = int(sys.argv[1]), int(sys.argv[2]), tuple(sys.argv[3:])


def pump(a, b):
    try:
        while data := a.recv(65536):
            b.sendall(data)
    except OSError:
        pass
    for s in (a, b):
        try:
            s.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


class Names(http.server.BaseHTTPRequestHandler):
    def do_CONNECT(self):
        host = self.path.rsplit(":", 1)[0]
        if not host.endswith(zones):
            print("outside the chain:", host, flush=True)
            self.send_error(403)
            return
        with socket.create_connection(("127.0.0.1", front)) as up:
            self.send_response(200)
            self.end_headers()
            t = threading.Thread(target=pump, args=(up, self.connection), daemon=True)
            t.start()
            pump(self.connection, up)
            t.join()

    def log_message(self, *a):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = daemon_threads = True


Server(("127.0.0.1", port), Names).serve_forever()
