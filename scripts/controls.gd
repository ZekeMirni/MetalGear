class_name Controls
## Registers the input actions in code, so the whole control scheme is readable in one place.
## Keys are physical positions, so they sit in the same place on every keyboard layout.

const KEYS := {
	"move_up": [KEY_W, KEY_UP],
	"move_down": [KEY_S, KEY_DOWN],
	"move_left": [KEY_A, KEY_LEFT],
	"move_right": [KEY_D, KEY_RIGHT],
	"crouch": [KEY_C, KEY_CTRL],
	"hug": [KEY_SPACE],
	"throw": [KEY_Q],
	"shoot": [KEY_F],
	"restart": [KEY_R],
	"pause": [KEY_ESCAPE],
}

const PAD_BUTTONS := {
	"crouch": JOY_BUTTON_B,
	"hug": JOY_BUTTON_A,
	"throw": JOY_BUTTON_X,
	"shoot": JOY_BUTTON_RIGHT_SHOULDER,
	"restart": JOY_BUTTON_BACK,
	"pause": JOY_BUTTON_START,
}

const PAD_AXES := {
	"move_up": [JOY_AXIS_LEFT_Y, -1.0],
	"move_down": [JOY_AXIS_LEFT_Y, 1.0],
	"move_left": [JOY_AXIS_LEFT_X, -1.0],
	"move_right": [JOY_AXIS_LEFT_X, 1.0],
}


static func register() -> void:
	for action: String in KEYS:
		if InputMap.has_action(action):
			continue
		InputMap.add_action(action, 0.25)
		for key: Key in KEYS[action]:
			var event := InputEventKey.new()
			event.physical_keycode = key
			InputMap.action_add_event(action, event)
		if PAD_BUTTONS.has(action):
			var button := InputEventJoypadButton.new()
			button.button_index = PAD_BUTTONS[action]
			InputMap.action_add_event(action, button)
		if PAD_AXES.has(action):
			var motion := InputEventJoypadMotion.new()
			motion.axis = PAD_AXES[action][0]
			motion.axis_value = PAD_AXES[action][1]
			InputMap.action_add_event(action, motion)
