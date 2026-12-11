class_name CombatAudioManager
extends Node

const SAMPLE_RATE: int = 22050
const VOICE_COUNT: int = 16

var wav_cache: Dictionary = {}
var voices: Array[AudioStreamPlayer] = []
var voice_idx: int = 0
var muted: bool = false

# Adaptive Chinese Pentatonic Guqin / Taiko BGM scheduler
var bgm_timer: float = 1.2
var drum_timer: float = 0.0
var guqin_notes: Array[AudioStreamWAV] = []
var taiko_wav: AudioStreamWAV = null

func _ready() -> void:
	for i in range(VOICE_COUNT):
		var p := AudioStreamPlayer.new()
		add_child(p)
		voices.append(p)
	_synthesize_all_sfx()

func _make_wav(samples: PackedFloat32Array) -> AudioStreamWAV:
	var n := samples.size()
	var bytes := PackedByteArray()
	bytes.resize(n * 2)
	for i in range(n):
		var v := clampi(int(roundf(clampf(samples[i], -1.0, 1.0) * 32767.0)), -32768, 32767)
		bytes[i * 2] = v & 0xFF
		bytes[i * 2 + 1] = (v >> 8) & 0xFF
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = bytes
	return wav

func _synth_whoosh(dur: float, f0: float, f1: float, gain: float) -> AudioStreamWAV:
	var n := int(dur * SAMPLE_RATE)
	var buf := PackedFloat32Array(); buf.resize(n)
	var lp := 0.0
	var ph := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var u := t / dur
		var env := sin(u * PI) * pow(1.0 - u, 0.45)
		var freq := lerpf(f0, f1, u)
		var alpha := clampf((freq * TAU) / float(SAMPLE_RATE), 0.01, 0.85)
		var noise := randf_range(-1.0, 1.0)
		lp += (noise - lp) * alpha
		ph += (freq * 1.45) * TAU / float(SAMPLE_RATE)
		buf[i] = (lp * 0.82 + sin(ph) * 0.18) * env * gain
	return _make_wav(buf)

func _synth_hit(dur: float, f0: float, f1: float, noise_mix: float, gain: float) -> AudioStreamWAV:
	var n := int(dur * SAMPLE_RATE)
	var buf := PackedFloat32Array(); buf.resize(n)
	var ph := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var u := t / dur
		var env := exp(-u * 6.5)
		var freq := lerpf(f0, f1, pow(u, 0.4))
		ph += freq * TAU / float(SAMPLE_RATE)
		var sig := sin(ph) * (1.0 - noise_mix) + randf_range(-1.0, 1.0) * noise_mix * exp(-u * 14.0)
		buf[i] = tanh(sig * 1.6) * env * gain
	return _make_wav(buf)

func _synth_clang(dur: float, freqs: Array, decay: float, gain: float) -> AudioStreamWAV:
	var n := int(dur * SAMPLE_RATE)
	var buf := PackedFloat32Array(); buf.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var u := t / dur
		var env := exp(-u * decay)
		var s := 0.0
		for j in range(freqs.size()):
			var f: float = freqs[j]
			s += sin(t * f * TAU) / float(j + 1)
		s += randf_range(-1.0, 1.0) * exp(-u * 26.0) * 0.45
		buf[i] = clampf(s * env * gain, -1.0, 1.0)
	return _make_wav(buf)

func _synth_pluck(dur: float, freq: float, gain: float) -> AudioStreamWAV:
	var n := int(dur * SAMPLE_RATE)
	var buf := PackedFloat32Array(); buf.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var u := t / dur
		var env := minf(1.0, t * 70.0) * exp(-u * 4.2)
		var s := sin(t * freq * TAU) * 0.65 + sin(t * freq * 2.0 * TAU) * 0.25 * exp(-u * 7.0) + sin(t * freq * 3.0 * TAU) * 0.10 * exp(-u * 11.0)
		buf[i] = s * env * gain
	return _make_wav(buf)

func _synthesize_all_sfx() -> void:
	# A-01: Sword slashes
	wav_cache["swing"] = _synth_whoosh(0.18, 920.0, 260.0, 0.55)
	wav_cache["swing3"] = _synth_whoosh(0.32, 680.0, 140.0, 0.72)
	# A-02: Hit impacts
	wav_cache["hit"] = _synth_hit(0.16, 170.0, 48.0, 0.45, 0.68)
	wav_cache["hit_heavy"] = _synth_hit(0.28, 125.0, 32.0, 0.35, 0.85)
	# A-03 & A-04: Block & Longquan Sword Parry Clang
	wav_cache["block"] = _synth_clang(0.22, [920.0, 1480.0, 2310.0], 8.5, 0.58)
	wav_cache["parry"] = _synth_clang(0.58, [1380.0, 2765.0, 4130.0, 5520.0], 4.8, 0.72)
	# A-05: Dodge & Perfect Dodge
	wav_cache["dodge"] = _synth_whoosh(0.22, 620.0, 190.0, 0.48)
	wav_cache["perfect"] = _synth_pluck(0.45, 1174.66, 0.55) # D6 jade chime
	# A-06: Skill Q (Sword Qi) & Skill E (Ink Boom)
	wav_cache["qi"] = _synth_clang(0.38, [1180.0, 2360.0, 3540.0], 6.5, 0.58)
	wav_cache["cast"] = _synth_whoosh(0.28, 320.0, 880.0, 0.55)
	wav_cache["boom"] = _synth_hit(0.52, 95.0, 26.0, 0.40, 0.92)
	# A-07: Enemy telegraph & crossbow
	wav_cache["ewind"] = _synth_clang(0.20, [740.0, 1110.0], 7.0, 0.38)
	wav_cache["shot"] = _synth_whoosh(0.14, 1450.0, 520.0, 0.46)
	# A-08: Material-aware footsteps
	wav_cache["step_grass"] = _synth_whoosh(0.08, 420.0, 180.0, 0.24)
	wav_cache["step_stone"] = _synth_hit(0.06, 520.0, 220.0, 0.65, 0.28)
	wav_cache["step_wood"] = _synth_hit(0.08, 210.0, 85.0, 0.35, 0.32)
	wav_cache["step_water"] = _synth_whoosh(0.16, 1280.0, 460.0, 0.36)
	# A-09: Pill, Loot, Gate, Boss Enrage, Win/Die
	wav_cache["pill"] = _synth_pluck(0.48, 880.0, 0.50)
	wav_cache["loot"] = _synth_clang(0.32, [1760.0, 2640.0], 6.0, 0.45)
	wav_cache["gate"] = _synth_clang(0.75, [220.0, 330.0, 440.0], 3.8, 0.62)
	wav_cache["boss_enrage"] = _synth_hit(0.65, 110.0, 34.0, 0.30, 0.88)
	wav_cache["win"] = _synth_pluck(0.85, 587.33, 0.55)
	wav_cache["die"] = _synth_hit(0.65, 82.0, 24.0, 0.25, 0.80)

	# A-10: D-Pentatonic Guqin notes (D3, E3, F#3, A3, B3, D4, E4, A4) & Taiko Drum
	for freq in [146.83, 164.81, 185.00, 220.00, 246.94, 293.66, 329.63, 440.00]:
		guqin_notes.append(_synth_pluck(1.35, freq, 0.20))
	taiko_wav = _synth_hit(0.34, 92.0, 38.0, 0.15, 0.34)

func play(sfx_name: String, vol_db: float = -4.0, pitch_jitter: float = 0.06) -> void:
	if muted or not wav_cache.has(sfx_name):
		return
	var p := voices[voice_idx]
	voice_idx = (voice_idx + 1) % VOICE_COUNT
	p.stream = wav_cache[sfx_name]
	p.volume_db = vol_db
	p.pitch_scale = 1.0 + randf_range(-pitch_jitter, pitch_jitter)
	p.play()

func update_bgm(dt: float, intensity: String) -> void:
	if muted:
		return
	bgm_timer -= dt
	if bgm_timer <= 0.0:
		bgm_timer = randf_range(1.6, 3.2) if intensity == "calm" else randf_range(0.65, 1.35)
		var p := voices[voice_idx]
		voice_idx = (voice_idx + 1) % VOICE_COUNT
		p.stream = guqin_notes[randi() % guqin_notes.size()]
		p.volume_db = -12.0 if intensity == "calm" else -10.0
		p.pitch_scale = 1.0
		p.play()

	if intensity == "fight" or intensity == "boss":
		drum_timer -= dt
		if drum_timer <= 0.0:
			drum_timer = 0.42 if intensity == "boss" else 0.68
			var p := voices[voice_idx]
			voice_idx = (voice_idx + 1) % VOICE_COUNT
			p.stream = taiko_wav
			p.volume_db = -9.0 if intensity == "boss" else -13.0
			p.pitch_scale = randf_range(0.95, 1.06)
			p.play()
