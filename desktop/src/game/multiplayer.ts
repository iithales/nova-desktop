import { PROTOCOL_VERSION, UPDATE_INTERVAL_MS, type PlayerState, type ServerMessage } from '../network/protocol'

export function connectPlayers(onPlayers: (players: Record<string, PlayerState | undefined>, self: string) => void, onStatus: (status: string) => void) {
  let socket: WebSocket | undefined, self = '', disposed = false, lastSent = 0
  let timeout: ReturnType<typeof setTimeout> | undefined
  function clear() { clearTimeout(timeout); onPlayers({}, '') }
  function connect() {
    if (disposed) return
    if (socket) { socket.onclose = socket.onerror = socket.onmessage = null; socket.close() }
    clear(); self = ''; onStatus('正在连接…')
    try {
      const url = new URL(import.meta.env.VITE_SERVER_URL || 'ws://127.0.0.1:2567/ws')
      if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('invalid protocol')
      if (url.pathname === '/') url.pathname = '/ws'
      const active = socket = new WebSocket(url)
      const fail = (message: string) => { if (disposed || socket !== active) return; clear(); onStatus(message); active.onclose = null; active.close() }
      timeout = setTimeout(() => fail('离线 · 可继续游戏'), 8000)
      active.onclose = () => { if (!disposed) { clear(); onStatus('离线 · 可继续游戏') } }
      active.onerror = () => fail('离线 · 可继续游戏')
      active.onmessage = event => {
        if (disposed) return
        try {
          const message: ServerMessage = JSON.parse(event.data)
          if (message.type === 'welcome') {
            if (message.version !== PROTOCOL_VERSION) { fail('协议不匹配'); return }
            self = message.sessionId; clearTimeout(timeout)
          }
          if ((message.type === 'welcome' || message.type === 'state') && self) {
            onStatus(`已连接 · ${Object.keys(message.players).length} 人在线`); onPlayers(message.players, self)
          } else if (message.type === 'error') onStatus(message.message)
        } catch { fail('联机数据错误 · 可继续游戏') }
      }
    } catch { onStatus('连接失败 · 可继续游戏') }
  }
  connect()
  return {
    reconnect: connect,
    send(player: PlayerState, now: number) {
      if (!self || socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 4096 || now - lastSent < UPDATE_INTERVAL_MS) return
      socket.send(JSON.stringify({ type: 'updatePlayer', player })); lastSent = now
    },
    dispose() { disposed = true; clear(); socket?.close() },
  }
}
