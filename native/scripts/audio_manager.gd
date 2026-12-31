extends Node
class_name NativeAudioManager

const SFX_STREAMS: Dictionary = {
	&"footstep": preload("res://assets/audio/footstep.wav"),
	&"pickup": preload("res://assets/audio/pickup.wav"),
	&"interaction": preload("res://assets/audio/interaction.wav"),
	&"attack": preload("res://assets/audio/attack.wav"),
	&"heavy_attack": preload("res://assets/audio/heavy_attack.wav"),
	&"hit": preload("res://assets/audio/hit.wav"),
	&"menu_open": preload("res://assets/audio/menu_open.wav"),
	&"menu_confirm": preload("res://assets/audio/menu_confirm.wav"),
	&"menu_cancel": preload("res://assets/audio/menu_cancel.wav"),
}
const SFX_PITCH_RANGES: Dictionary = {
	&"footstep": Vector2(0.94, 1.06),
	&"pickup": Vector2(0.98, 1.02),
	&"interaction": Vector2(0.98, 1.02),
	&"attack": Vector2(0.96, 1.04),
	&"heavy_attack": Vector2(0.97, 1.03),
	&"hit": Vector2(0.96, 1.04),
	&"menu_open": Vector2(0.99, 1.01),
	&"menu_confirm": Vector2(0.99, 1.01),
	&"menu_cancel": Vector2(0.99, 1.01),
}
const CAMPUS_MUSIC: AudioStream = preload("res://assets/audio/campus_theme.mp3")
const SFX_PLAYER_COUNT := 8
const FOOTSTEP_INTERVAL_MSEC := 150

var sfx_volume := 0.7
var music_volume := 0.16

var _sfx_players: Array[AudioStreamPlayer] = []
var _music_player: AudioStreamPlayer
var _music_tween: Tween
var _music_requested := false
var _next_sfx_player := 0
var _last_footstep_msec := -FOOTSTEP_INTERVAL_MSEC


func _ready() -> void:
	for index in range(SFX_PLAYER_COUNT):
		var player := AudioStreamPlayer.new()
		player.name = "SFXPlayer%d" % index
		add_child(player)
		_sfx_players.append(player)

	_music_player = AudioStreamPlayer.new()
	_music_player.name = "MusicPlayer"
	_music_player.stream = CAMPUS_MUSIC
	_music_player.volume_db = _volume_to_db(music_volume)
	_music_player.finished.connect(_on_music_finished)
	add_child(_music_player)


## Plays a short named effect; footsteps are rate-limited to avoid accidental spam.
func play_sfx(event: StringName) -> void:
	var key := str(event).to_lower()
	match key:
		"footsteps", "step":
			key = "footstep"
		"collect", "collectible":
			key = "pickup"
		"interact", "use":
			key = "interaction"
		"heavy", "heavyattack":
			key = "heavy_attack"
		"damage", "hurt":
			key = "hit"
		"menu", "menuopen":
			key = "menu_open"
		"confirm":
			key = "menu_confirm"
		"cancel":
			key = "menu_cancel"

	if key == "footstep":
		var now_msec := Time.get_ticks_msec()
		if now_msec - _last_footstep_msec < FOOTSTEP_INTERVAL_MSEC:
			return
		_last_footstep_msec = now_msec

	var stream: AudioStream = SFX_STREAMS.get(StringName(key))
	if stream == null or _sfx_players.is_empty():
		return
	var player: AudioStreamPlayer
	for offset in range(_sfx_players.size()):
		var index := (_next_sfx_player + offset) % _sfx_players.size()
		if not _sfx_players[index].playing:
			player = _sfx_players[index]
			_next_sfx_player = (index + 1) % _sfx_players.size()
			break
	if player == null:
		player = _sfx_players[_next_sfx_player]
		player.stop()
		_next_sfx_player = (_next_sfx_player + 1) % _sfx_players.size()
	player.stream = stream
	player.volume_db = _volume_to_db(sfx_volume)
	var pitch_range: Vector2 = SFX_PITCH_RANGES.get(StringName(key), Vector2.ONE)
	player.pitch_scale = randf_range(pitch_range.x, pitch_range.y)
	player.play()


## Starts the optional campus track. Music never starts automatically.
func play_music(track: StringName = &"campus", fade_seconds: float = 0.0) -> void:
	if track not in [&"campus", &"filter_coffee"]:
		push_warning("Unknown music track: %s" % track)
		return
	if _music_player == null:
		return

	_music_requested = true
	_stop_music_tween()
	_music_player.stream = CAMPUS_MUSIC
	if not _music_player.playing:
		_music_player.volume_db = _volume_to_db(0.0) if fade_seconds > 0.0 else _volume_to_db(music_volume)
		_music_player.play()
	if fade_seconds > 0.0:
		_tween_music_volume(music_volume, fade_seconds)
	else:
		_music_player.volume_db = _volume_to_db(music_volume)


func stop_music(fade_seconds: float = 0.0) -> void:
	if _music_player == null:
		return
	_music_requested = false
	_stop_music_tween()
	if not _music_player.playing:
		return
	if fade_seconds <= 0.0:
		_music_player.stop()
		return

	_music_tween = create_tween()
	_music_tween.tween_property(_music_player, "volume_db", _volume_to_db(0.0), fade_seconds)
	_music_tween.tween_callback(_music_player.stop)


## Volume setters use a linear 0.0–1.0 scale.
func set_music_volume(volume: float) -> void:
	music_volume = clampf(volume, 0.0, 1.0)
	if _music_player == null:
		return
	_stop_music_tween()
	_music_player.volume_db = _volume_to_db(music_volume)


func set_sfx_volume(volume: float) -> void:
	sfx_volume = clampf(volume, 0.0, 1.0)


func stop_all() -> void:
	stop_music()
	for player in _sfx_players:
		player.stop()


func _tween_music_volume(target: float, duration: float) -> void:
	_music_tween = create_tween()
	_music_tween.tween_property(_music_player, "volume_db", _volume_to_db(target), duration)


func _stop_music_tween() -> void:
	if _music_tween != null and _music_tween.is_running():
		_music_tween.kill()
	_music_tween = null


func _on_music_finished() -> void:
	if _music_requested:
		_music_player.play()


func _volume_to_db(volume: float) -> float:
	return linear_to_db(maxf(volume, 0.0001))
