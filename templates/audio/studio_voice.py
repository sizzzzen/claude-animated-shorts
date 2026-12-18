# Dashboard helper for Studio Kampung character voices: resolves the effective voice profile of a character
# document (active style -> actor preset -> character overrides) and renders a short audition line with the same
# cache / acting chain studio_score.py uses for films. JSON on stdin/stdout so vite.config.ts can call it.
#
#   python templates/audio/studio_voice.py catalog
#   echo '{"character": {...}, "tone": "biasa"}' | python templates/audio/studio_voice.py info
#   echo '{"character": {...}, "tone": "jual", "text": "..."}' | python templates/audio/studio_voice.py preview out.wav
import json
import os
import sys
import wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import studio_score as ss  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def _gemini_key_set():
    return bool(ss.gemini_keys())


def catalog():
    """active style + every actor preset's resolved Gemini/edge voice (for the dashboard's Setting & Karakter menus)."""
    data = ss.load_voice_styles()
    style = ss.active_style()
    sa = style.get("actors") or {}
    actors = []
    for key, base in ss.VOICE_ACTORS.items():
        gem = {**ss.GEMINI_FALLBACK, **(base.get("gemini") or {})}
        s = sa.get(key) if isinstance(sa.get(key), dict) else {}
        for k, v in s.items():
            if k in ss._GEMINI_KEYS and v is not None and v != "":
                gem[k] = v
        actors.append({
            "key": key, "label": base.get("label", key), "role": key,
            "voice": gem["voice"], "style": gem["style"],
            "model": gem.get("model") or ss.gemini_model(),
            "edgeVoice": base.get("voice", ""),
            "edgeRate": f"{int(base.get('rate', 0)):+d}%",
            "edgePitch": f"{int(base.get('pitch', 0)):+d}Hz",
        })
    styles = []
    active = style.get("id", "")
    for sid, st in (data.get("styles") or {}).items():
        styles.append({
            "id": sid, "label": st.get("label", sid), "description": st.get("description", ""),
            "active": sid == active, "model": st.get("gemini_model", ""), "provider": st.get("provider", "auto"),
        })
    provider, note = ss.tts_provider()
    return {
        "style": active, "styleLabel": style.get("label", active), "description": style.get("description", ""),
        "provider": provider, "note": note, "model": ss.gemini_model(),
        "styles": styles, "actors": actors,
        "tones": {**ss.TONE_STYLE, **(style.get("tone_style") or {})},
        "geminiKey": _gemini_key_set(),
        "geminiKeys": len(ss.gemini_keys()),
    }


def public_profile(ch, tone="biasa", provider=None):
    prof = ss.voice_profile(ch or {}, tone, provider)
    gem = prof["gemini"]
    style = ss.active_style()
    st = (style.get("actors") or {}).get(prof["key"]) or {}
    override = (ch or {}).get("voice") if isinstance((ch or {}).get("voice"), dict) else {}
    go = override.get("gemini") if isinstance(override.get("gemini"), dict) else {}
    return {
        "style": prof.get("style", ""), "styleLabel": style.get("label", ""),
        "provider": prof["provider"], "actorKey": prof["key"], "actorLabel": prof["label"],
        "autoActor": not bool(override.get("actor")),
        "gemini": {
            "voice": gem["voice"], "style": gem["style"],
            "actorStyle": st.get("style", gem["style"]),
            "effectiveStyle": ss.gemini_style(prof, tone),
            "model": gem.get("model") or ss.gemini_model(),
        },
        "edge": {
            "voice": prof["voice"],
            "rate": f"{int(prof['rate']):+d}%", "pitch": f"{int(prof['pitch']):+d}Hz",
        },
        "override": {"voice": bool(go.get("voice")), "style": bool(go.get("style")), "actor": bool(override.get("actor")),
                     "provider": override.get("provider") in ("gemini", "edge")},
        "tone": prof["tone"],
    }


def render_preview(payload, out_path):
    ch = payload.get("character") or {}
    tone = str(payload.get("tone") or "biasa")
    text = str(payload.get("text") or "").strip()[:320]
    if not text:
        raise RuntimeError("Teks pratinjau kosong.")
    script = {
        "id": "preview", "seconds": 12, "cast": [{"characterId": "__preview"}],
        "dialog": [{"characterId": "__preview", "at": 0, "text": text, "tone": tone}],
    }
    res = ss.prepare_dialog(script, cast_override={"__preview": ch})
    if not res["lines"]:
        raise RuntimeError(res.get("warn") or "Suara tidak bisa dibuat (periksa API key / koneksi).")
    m = res["lines"][0]
    x = np.asarray(m["x"], dtype=np.float64)
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype("<i2")
    parent = os.path.dirname(os.path.abspath(out_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with wave.open(out_path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(ss.SR)
        w.writeframes(pcm.tobytes())
    prof = m["profile"]
    return {
        "ok": True, "dur": round(float(m["dur"]), 2), "provider": prof.get("provider", ""),
        "actorKey": prof["key"], "actorLabel": prof["label"], "voice": m.get("voice", ""),
        "style": m.get("style", ""), "tone": tone, "warn": res.get("warn", ""),
    }


def main():
    args = sys.argv[1:]
    if not args:
        raise RuntimeError("pakai: studio_voice.py catalog | info | preview <out.wav>")
    mode = args[0]
    if mode == "catalog":
        print(json.dumps(catalog(), ensure_ascii=False))
    elif mode == "info":
        payload = json.loads(sys.stdin.read() or "{}")
        ch = payload.get("character") if isinstance(payload.get("character"), dict) else payload
        print(json.dumps(public_profile(ch, str(payload.get("tone") or "biasa")), ensure_ascii=False))
    elif mode == "preview":
        if len(args) < 2:
            raise RuntimeError("preview butuh path keluaran .wav")
        payload = json.loads(sys.stdin.read() or "{}")
        print(json.dumps(render_preview(payload, args[1]), ensure_ascii=False))
    else:
        raise RuntimeError(f"mode tidak dikenal: {mode}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
