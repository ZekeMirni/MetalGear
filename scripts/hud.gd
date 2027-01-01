extends CanvasLayer
## On-screen text and the pause, win and caught menu.

const CALM := Color(0.75, 0.9, 0.8)
const SUSPICIOUS := Color(1.0, 0.7, 0.25)
const ALARM := Color(1.0, 0.3, 0.25)
const CONTROLS := "WASD  move     C  crouch     Space  hug wall     Q  throw pebble     F  shoot     R  restart     Esc  menu"

@export var game: Game
@export var guard: Guard

var _objective := Label.new()
var _status := Label.new()
var _stance := Label.new()
var _ammo := Label.new()
var _menu := PanelContainer.new()
var _title := Label.new()
var _detail := Label.new()
var _resume := Button.new()
var _restart := Button.new()


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_place(_objective, Control.PRESET_TOP_LEFT, 22)
	_place(_status, Control.PRESET_CENTER_TOP, 30)
	_place(_stance, Control.PRESET_BOTTOM_LEFT, 22)
	_place(_ammo, Control.PRESET_TOP_RIGHT, 22)
	var help := Label.new()
	help.text = CONTROLS
	_place(help, Control.PRESET_CENTER_BOTTOM, 18)
	_build_menu()
	game.changed.connect(_on_game_changed)
	_on_game_changed()


func _process(_delta: float) -> void:
	if game.is_alarm():
		_status.text = "ALARM  %.0f" % ceilf(game.alarm_left)
		_status.modulate = ALARM
	elif guard.is_down():
		_status.text = "GUARD DOWN"
		_status.modulate = CALM
	elif guard.state == Guard.State.INVESTIGATE or guard.awareness > 0.05:
		_status.text = "SUSPICIOUS"
		_status.modulate = SUSPICIOUS
	else:
		_status.text = "UNNOTICED"
		_status.modulate = CALM
	var player := game.player
	_ammo.text = "Shots left  %d" % player.ammo
	if player.is_hugging():
		_stance.text = "Against the wall" + (", crouched" if player.crouched else "")
	elif player.crouched:
		_stance.text = "Crouched, hidden in ferns" if player.is_concealed() else "Crouched"
	else:
		_stance.text = "Standing"


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("pause") and game.state == Game.State.PLAYING:
		if get_tree().paused:
			_close_menu()
		else:
			get_tree().paused = true
			_open_menu("Paused", "", true)
	elif event.is_action_pressed("restart") and get_tree().paused:
		game.restart()


func _on_game_changed() -> void:
	match game.state:
		Game.State.WON:
			var seen := "You were never detected." if game.times_detected == 0 \
				else "Alarms raised: %d" % game.times_detected
			_open_menu("You got away with the map", seen, false)
		Game.State.CAUGHT:
			_open_menu("Caught", "The guard reached you.", false)
	if not game.has_map:
		_objective.text = "Take the survey map from the open shelter in the north-east"
	elif game.is_alarm():
		_objective.text = "Lose the guard. You can't leave during an alarm"
	else:
		_objective.text = "Reach the canoe on the creek in the north-west"


func _place(label: Label, preset: Control.LayoutPreset, font_size: int) -> void:
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_outline_color", Color(0.0, 0.0, 0.0, 0.8))
	label.add_theme_constant_override("outline_size", 8)
	label.grow_horizontal = Control.GROW_DIRECTION_BOTH
	label.grow_vertical = Control.GROW_DIRECTION_BOTH
	match preset:
		Control.PRESET_TOP_LEFT, Control.PRESET_BOTTOM_LEFT:
			label.grow_horizontal = Control.GROW_DIRECTION_END
		Control.PRESET_TOP_RIGHT:
			label.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	match preset:
		Control.PRESET_TOP_LEFT, Control.PRESET_CENTER_TOP, Control.PRESET_TOP_RIGHT:
			label.grow_vertical = Control.GROW_DIRECTION_END
		_:
			label.grow_vertical = Control.GROW_DIRECTION_BEGIN
	add_child(label)
	label.set_anchors_and_offsets_preset(preset, Control.PRESET_MODE_MINSIZE, 24)


func _build_menu() -> void:
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 14)
	var margin := MarginContainer.new()
	for side: String in ["left", "right", "top", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 36)
	_menu.add_child(margin)
	margin.add_child(box)
	_title.add_theme_font_size_override("font_size", 40)
	_detail.add_theme_font_size_override("font_size", 22)
	for label: Label in [_title, _detail]:
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		box.add_child(label)
	var quit := Button.new()
	_resume.text = "Resume"
	_restart.text = "Restart"
	quit.text = "Quit"
	_resume.pressed.connect(_close_menu)
	_restart.pressed.connect(game.restart)
	quit.pressed.connect(get_tree().quit)
	for button: Button in [_resume, _restart, quit]:
		button.add_theme_font_size_override("font_size", 24)
		button.custom_minimum_size = Vector2(280.0, 48.0)
		box.add_child(button)
	_menu.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_menu.grow_vertical = Control.GROW_DIRECTION_BOTH
	_menu.hide()
	add_child(_menu)
	_menu.set_anchors_and_offsets_preset(Control.PRESET_CENTER)


func _open_menu(title: String, detail: String, can_resume: bool) -> void:
	_title.text = title
	_detail.text = detail
	_detail.visible = detail != ""
	_resume.visible = can_resume
	_menu.show()
	(_resume if can_resume else _restart).grab_focus()


func _close_menu() -> void:
	get_tree().paused = false
	_menu.hide()
