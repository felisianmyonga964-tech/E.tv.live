import { hasConfiguredBackend, wsUrl } from './apiBase';

type WsListener = (payload: Record<string, any>) => void;

class SignalingClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: number | null = null;
  private queue: Record<string, unknown>[] = [];
  private currentIdentity: { userId: string; userName: string; userAvatar: string } | null = null;
  public peerId: string | null = null;
  public connected = false;

  reconnectNow() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connected = false;
    this.emit({ type: 'ws:status', connected: false });
    this.connect();
  }

  connect() {
    if (!hasConfiguredBackend()) {
      this.connected = false;
      this.emit({ type: 'ws:status', connected: false });
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = wsUrl();

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        if (this.currentIdentity) {
          this.send({ type: 'identity', ...this.currentIdentity });
        }
        while (this.queue.length > 0) {
          const item = this.queue.shift();
          if (item) ws.send(JSON.stringify(item));
        }
        this.emit({ type: 'ws:status', connected: true });
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'welcome' && payload.peerId) {
            this.peerId = payload.peerId;
          }
          this.emit(payload);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.emit({ type: 'ws:status', connected: false });
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        this.connected = false;
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 2500);
  }

  setIdentity(identity: { userId: string; userName: string; userAvatar: string }) {
    this.currentIdentity = identity;
    this.send({ type: 'identity', ...identity });
  }

  send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      if (this.queue.length < 25) {
        this.queue.push(payload);
      }
      this.connect();
    }
  }

  subscribe(listener: WsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(payload: Record<string, any>) {
    for (const listener of this.listeners) {
      listener(payload);
    }
  }
}

export const signaling = new SignalingClient();
