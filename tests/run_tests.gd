extends SceneTree
## Plays the real game with simulated key presses. Run it from the project folder:
##   godot --headless --path . --fixed-fps 60 --script res://tests/run_tests.gd

const TIMEOUT := 60 * 90

var _failures := 0
var _game: Game
var _player: Player
var _guard: Guard


func _initialize() -> void:
	await _test_win_unseen()
	await _test_detected_and_caught()
	await _test_cornered()
	await _test_alarm_can_be_escaped()
	await _test_sight()
	await _test_noise()
	await _test_wall_hug()
	await _test_gun()
	await _test_pause_and_restart()
	print("\n%s" % ("ALL TESTS PASSED" if _failures == 0 else "%d CHECKS FAILED" % _failures))
	quit(mini(_failures, 1))


func _test_win_unseen() -> void:
	await _start("Win: take the map and leave by canoe without being seen")
	# Hide in the ferns outside until the guard is on the far side of the store hut.
	await _press("crouch")
	await _walk_to([Vector2(-5, 13)])
	_check(_player.is_concealed(), "crouching in the ferns counts as hidden")
	await _wait_until(func() -> bool: return _guard._route_index == 2)
	await _press("crouch")
	await _walk_to([Vector2(-1, 9), Vector2(-1, 3), Vector2(2.5, 1), Vector2(3, -6), Vector2(10.2, -7)])
	_check(_game.has_map, "picked up the map")
	_check(_game.state == Game.State.PLAYING, "taking the map alone does not win")
	# Wait behind the shelter wall for the guard to come past and go round the hut again.
	await _walk_to([Vector2(12, -4.6)])
	await _press("crouch")
	await _wait_until(func() -> bool: return _guard._route_index == 0)
	await _wait_until(func() -> bool: return _guard._route_index == 2 and _guard.global_position.z > 0.0)
	await _press("crouch")
	await _walk_to([Vector2(8, -6), Vector2(4, -10), Vector2(-5, -10.5), Vector2(-10, -11), Vector2(-10, -14)])
	await _frames(5)
	_check(_game.state == Game.State.WON, "reached the canoe and won")
	_check(_game.times_detected == 0, "no alarm was raised")
	_check(_hud_shows("You got away with the map"), "the win screen is showing")


func _test_detected_and_caught() -> void:
	await _start("Detection: step into the guard's view and get caught")
	await _place(Vector2(-3, -7), Vector2(3, -7), 90.0)
	await _wait_until(func() -> bool: return _game.is_alarm(), 180)
	_check(_game.is_alarm(), "the guard raised the alarm")
	_check(_guard.state == Guard.State.CHASE, "the guard gives chase")
	_game.has_map = true
	_game.level.exit_point.global_position = _player.global_position
	await _frames(5)
	_check(_game.state == Game.State.PLAYING, "cannot leave during an alarm")
	await _wait_until(func() -> bool: return _game.state != Game.State.PLAYING, 600)
	_check(_game.state == Game.State.CAUGHT, "the guard caught the player")
	_check(_hud_shows("Caught"), "the caught screen is showing")


func _test_cornered() -> void:
	await _start("Detection: a player backed into a corner is still caught")
	await _place(Vector2(12.7, -4.1), Vector2(6, -6.5), -90.0)
	_guard._wait = 5.0
	await _wait_until(func() -> bool: return _game.state != Game.State.PLAYING, 900)
	_check(_game.state == Game.State.CAUGHT, "the guard caught the player")


func _test_alarm_can_be_escaped() -> void:
	await _start("Escape: break line of sight and wait out the alarm")
	_guard._wait = 5.0
	await _place(Vector2(-1, 9.5), Vector2(-1, 1), 180.0)
	await _wait_until(func() -> bool: return _game.is_alarm(), 180)
	_check(_game.is_alarm(), "the alarm started")
	# Round the west end of the wall, behind the store hut and into the ferns in the yard.
	await _walk_to([Vector2(-10, 9.5), Vector2(-13.5, 8), Vector2(-10.3, 3), Vector2(-10, -2.5), Vector2(-3, -2.8)])
	await _walk_to([Vector2(2, -3.5), Vector2(4.5, -0.2)])
	await _press("crouch")
	await _wait_until(func() -> bool: return not _game.is_alarm(), 60 * 60)
	_check(not _game.is_alarm() and _game.state == Game.State.PLAYING, "the alarm ended and the player is free")
	await _wait_until(func() -> bool: return _guard.state == Guard.State.PATROL, 60 * 30)
	_check(_guard.state == Guard.State.PATROL, "the guard went back to the patrol")


func _test_sight() -> void:
	await _start("Sight: walls, low cover, ferns and distance")
	_guard.set_physics_process(false)
	await _place(Vector2(7, 4.5), Vector2(7, 0.5), 180.0)
	_check(not _guard.can_see(_player), "a wall blocks sight")
	await _place(Vector2(2.2, 6), Vector2(2.2, 1), 180.0)
	_check(_guard.can_see(_player), "standing behind low crates is seen")
	await _press("crouch")
	_check(not _guard.can_see(_player), "crouching behind low crates is hidden")
	await _place(Vector2(-5, 13), Vector2(-5, 17), 0.0)
	_check(not _guard.can_see(_player), "crouching in ferns is hidden")
	await _place(Vector2(-5, 13), Vector2(-5, 14.5), 0.0)
	_check(_guard.can_see(_player), "ferns do not help when the guard is right there")
	await _press("crouch")
	await _place(Vector2(-5, 13), Vector2(-5, 17), 0.0)
	_check(_guard.can_see(_player), "standing in ferns is seen")
	await _place(Vector2(2, 14), Vector2(2, 17), 180.0)
	_check(not _guard.can_see(_player), "the guard does not see behind")
	await _place(Vector2(-14, 11.5), Vector2(6, 11.5), 90.0)
	_check(not _guard.can_see(_player), "the guard does not see past the sight range")


func _test_noise() -> void:
	await _start("Noise: footsteps and pebbles draw the guard, crouching does not")
	await _place(Vector2(3, 10), Vector2(3, 6.8), 0.0)
	_guard._wait = 100.0
	await _press("crouch")
	await _walk_to([Vector2(6, 10)])
	_check(_guard.state == Guard.State.PATROL, "crouch-walking past the wall is silent")
	await _press("crouch")
	await _walk_to([Vector2(3, 10)])
	_check(_guard.state == Guard.State.INVESTIGATE, "walking past the wall is heard")

	await _start("Noise: thrown pebble")
	await _place(Vector2(-12, 12), Vector2(-2, 5), 0.0)
	_guard._wait = 100.0
	_player.rotation.y = deg_to_rad(-90.0)
	await _press("throw")
	await _frames(45)
	_check(_guard.state == Guard.State.INVESTIGATE, "the guard goes to look at the pebble")
	_check(_guard._goal.distance_to(_player.global_position) > 6.0, "and not at the player")


func _test_wall_hug() -> void:
	await _start("Wall hug: stick to the wall, stop at the corner, let go")
	_guard.set_physics_process(false)
	await _place(Vector2(-6, 9), Vector2(10, -11), 0.0)
	await _press("hug")
	_check(_player.is_hugging(), "pressed against the wall")
	Input.action_press("move_right")
	await _frames(300)
	Input.action_release("move_right")
	_check(_player.is_hugging(), "still on the wall after sliding along it")
	_check(absf(_player.global_position.x + 3.0) < 0.5, "stopped at the end of the wall")
	Input.action_press("move_down")
	await _frames(40)
	Input.action_release("move_down")
	_check(not _player.is_hugging(), "moving away lets go")


func _test_gun() -> void:
	await _start("Gun: loud, limited, blocked by walls")
	await _place(Vector2(-12, 15), Vector2(2, -7.5), 0.0)
	await _press("shoot")
	_check(_player.ammo == 5, "a shot uses one round")
	_check(_guard.state == Guard.State.PATROL, "a shot out of earshot is ignored")
	await _place(Vector2(7, 4.5), Vector2(7, 0.5), 180.0)
	_guard._wait = 100.0
	_player.rotation.y = 0.0
	await _frames(40)
	await _press("shoot")
	_check(not _guard.is_down(), "a wall stops the shot")
	_check(_guard.state == Guard.State.INVESTIGATE, "the guard comes to look")
	_guard.set_physics_process(false)
	await _place(Vector2(-1, 14), Vector2(-1, 10), 180.0)
	_player.rotation.y = deg_to_rad(8.0)
	await _frames(40)
	await _press("shoot")
	_check(not _guard.is_down(), "an alert guard survives the first hit")
	await _frames(40)
	await _press("shoot")
	_check(_guard.is_down(), "the second hit puts the guard down")
	for i in 4:
		await _frames(40)
		await _press("shoot")
	_check(_player.ammo == 0, "the pistol runs dry at zero")


func _test_pause_and_restart() -> void:
	await _start("Pause and restart")
	_send_key("pause")
	await _frames(3)
	_check(paused and _hud_shows("Paused"), "the menu pauses the game")
	_send_key("pause")
	await _frames(3)
	_check(not paused, "and closes again")
	_game.has_map = true
	_player.ammo = 0
	var old := _game.get_instance_id()
	_send_key("restart")
	await _frames(10)
	var fresh := current_scene as Game
	_check(fresh.get_instance_id() != old and not fresh.has_map and fresh.player.ammo == 6, "restart starts over")


# Helpers

func _start(title: String) -> void:
	print("\n", title)
	for action: String in ["move_up", "move_down", "move_left", "move_right"]:
		if InputMap.has_action(action):
			Input.action_release(action)
	change_scene_to_file("res://scenes/main.tscn")
	await _frames(10)
	_game = current_scene
	_player = _game.player
	_guard = _game.get_node("Guard")


func _check(passed: bool, what: String) -> void:
	print("  %s  %s" % ["ok  " if passed else "FAIL", what])
	if not passed:
		_failures += 1


func _frames(count: int) -> void:
	for i in count:
		await physics_frame


## Puts both people somewhere. Heading 0 looks north (up the screen), 90 looks west.
func _place(player_at: Vector2, guard_at: Vector2, guard_heading: float) -> void:
	_player.global_position = Vector3(player_at.x, 0.0, player_at.y)
	_guard.global_position = Vector3(guard_at.x, 0.0, guard_at.y)
	_guard.rotation.y = deg_to_rad(guard_heading)
	await _frames(2)


func _press(action: String) -> void:
	Input.action_press(action)
	await _frames(2)
	Input.action_release(action)
	await _frames(2)


func _send_key(action: String) -> void:
	var event := InputEventAction.new()
	event.action = action
	event.pressed = true
	Input.parse_input_event(event)
	event = event.duplicate()
	event.pressed = false
	Input.parse_input_event(event)


func _wait_until(condition: Callable, limit := TIMEOUT) -> void:
	for i in limit:
		if condition.call():
			return
		await physics_frame


func _walk_to(points: Array[Vector2]) -> void:
	for point in points:
		for i in 1200:
			var offset := point - Vector2(_player.global_position.x, _player.global_position.z)
			if offset.length() < 0.25 or not _player.active:
				break
			if i == 1199:
				_check(false, "walk to %s, stuck at %s" % [point, _player.global_position])
			var push := offset.normalized()
			Input.action_press("move_right", maxf(push.x, 0.0))
			Input.action_press("move_left", maxf(-push.x, 0.0))
			Input.action_press("move_down", maxf(push.y, 0.0))
			Input.action_press("move_up", maxf(-push.y, 0.0))
			await physics_frame
	for action: String in ["move_up", "move_down", "move_left", "move_right"]:
		Input.action_release(action)
	await _frames(3)


func _hud_shows(title: String) -> bool:
	var hud := _game.get_node("Hud")
	return hud._menu.visible and hud._title.text == title
