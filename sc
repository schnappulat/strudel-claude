#!/bin/bash
# Steuerung für Strudel + Claude: sc start|stop|status|log
DIR="$(dirname "$(readlink -f "$0")")"
LOG="$DIR/server.log"
NODE="$HOME/.local/node/bin/node"

pid() { pgrep -f "^$NODE $DIR/server.mjs"; }
running() { [ -n "$(pid)" ]; }

urls() {
  echo "  Auf diesem Pi:   http://localhost:8090/"
  for ip in $(hostname -I); do
    [[ $ip == *.*.*.* ]] && echo "  Im Heimnetz:     https://$ip:8443/   (Zertifikatswarnung einmal bestätigen)"
  done
}

case "$1" in
  start)
    if running; then echo "Läuft bereits (PID $(pid))."; urls; exit 0; fi
    cd "$DIR" && PATH="$HOME/.local/bin:$PATH" setsid nohup "$NODE" "$DIR/server.mjs" >>"$LOG" 2>&1 </dev/null &
    sleep 1.5
    if running; then echo "Gestartet."; urls; else echo "Start fehlgeschlagen, siehe $LOG"; tail -5 "$LOG"; exit 1; fi
    ;;
  stop)
    if running; then
      kill $(pid)
      for _ in 1 2 3 4 5 6 7 8 9 10; do running || break; sleep 0.3; done
      if running; then echo "Server reagiert nicht, PID $(pid)"; exit 1; fi
      echo "Gestoppt."
    else
      echo "Läuft nicht."
    fi
    ;;
  status)
    if running; then echo "Läuft (PID $(pid))."; urls; else echo "Läuft nicht."; fi
    ;;
  log)
    tail -n 40 -f "$LOG"
    ;;
  *)
    echo "Aufruf: sc start|stop|status|log"
    exit 1
    ;;
esac
