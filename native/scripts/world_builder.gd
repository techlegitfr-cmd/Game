extends RefCounted

static func build(parent: Node3D, data: Dictionary) -> void:
	if parent == null or data.is_empty():
		return

	var grass_material := _make_material(Color("#d9e3c8"), "grass.svg", 0.34)
	var paving_material := _make_material(Color("#f0ece0"), "paving.svg", 0.72)
	var plaster_material := _make_material(Color("#f3e5c9"), "plaster.svg", 0.55)
	var wood_material := _make_material(Color("#e8c99e"), "wood.svg", 0.6)
	var glass_material := _make_material(Color("#b8d5d8"), "glass.svg", 0.5, 0.2, 0.12)
	glass_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_material.albedo_color.a = 0.58
	var materials := {
		"grass": grass_material,
		"campus": paving_material,
		"school": _make_material(Color("#d3d0c4"), "paving.svg", 0.48),
		"wall": plaster_material,
		"fence": _make_material(Color("#a6b2ad"), "metal.svg", 0.5, 0.68, 0.18),
		"desk": wood_material,
		"glass": glass_material,
		"pillar": _make_material(Color("#f0dfbd"), "plaster.svg", 0.5),
		"wood": _make_material(Color("#bd895e"), "wood.svg", 0.52),
		"gate": _make_material(Color("#a9b99b"), "metal.svg", 0.5, 0.72, 0.08),
		"locker": _make_material(Color("#a8c1c8"), "metal.svg", 0.8, 0.34, 0.48),
		"pickup": _make_material(Color("#ffd764"), "pickup.svg", 0.8, 0.3, 0.18),
		"arena_red": _make_material(Color("#c94b4b"), "metal.svg", 0.5, 0.55, 0.22),
		"arena_blue": _make_material(Color("#4b79c9"), "metal.svg", 0.5, 0.55, 0.22),
	}

	var environment := Environment.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = Color("#477eae")
	sky_material.sky_horizon_color = Color("#c5d7df")
	sky_material.ground_bottom_color = Color("#66705f")
	sky_material.ground_horizon_color = Color("#a8b2a0")
	var sky := Sky.new()
	sky.sky_material = sky_material
	environment.background_mode = Environment.BG_SKY
	environment.sky = sky
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	environment.ambient_light_color = Color("#dbe5e8")
	environment.ambient_light_energy = 0.72
	environment.ambient_light_sky_contribution = 0.8
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	environment.fog_enabled = true
	environment.fog_light_color = Color("#c4d6dc")
	environment.fog_light_energy = 0.8
	environment.fog_density = 0.006
	environment.fog_sky_affect = 0.25
	var world_environment := WorldEnvironment.new()
	world_environment.environment = environment
	parent.add_child(world_environment)

	var sunlight := DirectionalLight3D.new()
	sunlight.rotation_degrees = Vector3(-52.0, -34.0, 0.0)
	sunlight.light_color = Color("#fff2d9")
	sunlight.light_energy = 1.15
	sunlight.shadow_enabled = true
	sunlight.shadow_blur = 1.35
	sunlight.shadow_bias = 0.045
	sunlight.shadow_normal_bias = 1.0
	parent.add_child(sunlight)

	var half := maxf(float(data.get("worldHalf", 46.0)), 1.0)
	_add_solid_box(parent, Vector3(0.0, -0.16, 0.0), Vector3(half * 2.0, 0.3, half * 2.0), materials["grass"], "WorldFloor")
	_add_solid_box(parent, Vector3(0.0, 0.005, -1.0), Vector3(76.0, 0.03, 52.0), materials["school"], "SchoolFloor")

	var campus: Variant = data.get("campusRect", {})
	if campus is Dictionary:
		var x1 := float(campus.get("x1", 0.0))
		var z1 := float(campus.get("z1", 0.0))
		var x2 := float(campus.get("x2", 0.0))
		var z2 := float(campus.get("z2", 0.0))
		var campus_width := absf(x2 - x1)
		var campus_depth := absf(z2 - z1)
		if campus_width > 0.0 and campus_depth > 0.0:
			_add_solid_box(
				parent,
				Vector3((x1 + x2) * 0.5, 0.015, (z1 + z2) * 0.5),
				Vector3(campus_width, 0.03, campus_depth),
				materials["campus"],
				"CampusFloor"
			)

	var arena: Variant = data.get("fightArena", {})
	if arena is Dictionary:
		var arena_x := float(arena.get("cx", 0.0))
		var arena_z := float(arena.get("cz", 0.0))
		var arena_half_width := float(arena.get("halfW", 0.0))
		var arena_half_depth := float(arena.get("halfD", 0.0))
		if arena_half_width > 0.0 and arena_half_depth > 0.0:
			for level in range(3):
				var rope_y := 0.38 + float(level) * 0.28
				var rope_size := Vector3(arena_half_width * 2.0, 0.07, 0.07)
				var side_size := Vector3(0.07, 0.07, arena_half_depth * 2.0)
				_add_box(parent, Vector3(arena_x, rope_y, arena_z - arena_half_depth), rope_size, materials["arena_red"], "ArenaNorthRope%d" % level)
				_add_box(parent, Vector3(arena_x, rope_y, arena_z + arena_half_depth), rope_size, materials["arena_blue"], "ArenaSouthRope%d" % level)
				_add_box(parent, Vector3(arena_x - arena_half_width, rope_y, arena_z), side_size, materials["arena_red"], "ArenaWestRope%d" % level)
				_add_box(parent, Vector3(arena_x + arena_half_width, rope_y, arena_z), side_size, materials["arena_blue"], "ArenaEastRope%d" % level)
			for corner_x in [-1.0, 1.0]:
				for corner_z in [-1.0, 1.0]:
					var corner := MeshInstance3D.new()
					corner.name = "ArenaCornerPost"
					corner.mesh = _box_mesh(Vector3(0.24, 1.25, 0.24))
					corner.material_override = materials["arena_red"] if corner_x < 0.0 else materials["arena_blue"]
					corner.position = Vector3(arena_x + corner_x * arena_half_width, 0.62, arena_z + corner_z * arena_half_depth)
					parent.add_child(corner)

	for item in data.get("walls", []):
		if not item is Dictionary:
			continue
		var width := maxf(float(item.get("w", 0.0)), 0.05)
		var depth := maxf(float(item.get("d", 0.0)), 0.05)
		var height := maxf(float(item.get("h", data.get("wallHeight", 3.0))), 0.05)
		var base_y := float(item.get("y", 0.0))
		var wall_center := Vector3(float(item.get("x", 0.0)), base_y + height * 0.5, float(item.get("z", 0.0)))
		var wall_size := Vector3(width, height, depth)
		var wall_material: Material = _wall_material(str(item.get("kind", "solid")), materials)
		var body := StaticBody3D.new()
		body.name = str(item.get("id", "Wall"))
		body.position = wall_center
		var wall_mesh := MeshInstance3D.new()
		wall_mesh.name = "Visual"
		wall_mesh.mesh = _box_mesh(wall_size)
		wall_mesh.material_override = wall_material
		body.add_child(wall_mesh)
		var collision := CollisionShape3D.new()
		var box_shape := BoxShape3D.new()
		box_shape.size = wall_size
		collision.shape = box_shape
		body.add_child(collision)
		parent.add_child(body)

	for item in data.get("benches", []):
		if not item is Dictionary:
			continue
		var width := maxf(float(item.get("width", 2.4)), 0.25)
		var depth := maxf(float(item.get("depth", 0.8)), 0.25)
		var bench_mesh := _boxes_mesh([
			[Vector3(0.0, 0.76, -depth * 0.2), Vector3(width, 0.12, depth * 0.55)],
			[Vector3(0.0, 0.48, depth * 0.15), Vector3(width * 0.92, 0.11, depth * 0.48)],
			[Vector3(-width * 0.43, 0.25, 0.0), Vector3(0.1, 0.5, 0.12)],
			[Vector3(width * 0.43, 0.25, 0.0), Vector3(0.1, 0.5, 0.12)],
			[Vector3(0.0, 0.67, depth * 0.18), Vector3(width * 0.86, 0.1, 0.1)],
		])
		_add_mesh(
			parent,
			bench_mesh,
			materials["desk"],
			Vector3(float(item.get("x", 0.0)), 0.0, float(item.get("z", 0.0))),
			float(item.get("rotY", 0.0)),
			str(item.get("id", "Bench"))
		)

	for item in data.get("doors", []):
		if not item is Dictionary:
			continue
		var width := maxf(float(item.get("width", 1.0)), 0.2)
		var height := maxf(float(item.get("height", 2.8)), 0.2)
		var axis := str(item.get("axis", "x"))
		var door_size := Vector3(width, height, 0.16) if axis == "x" else Vector3(0.16, height, width)
		var door_kind := str(item.get("kind", "wood"))
		var door_material: Material = materials["gate"] if door_kind == "campus_gate" else materials["wood"]
		var door_node := _add_solid_box(
			parent,
			Vector3(float(item.get("x", 0.0)), height * 0.5, float(item.get("z", 0.0))),
			door_size,
			door_material,
			str(item.get("id", "Door"))
		)
		_add_interaction(door_node, "native_door", item)

	for item in data.get("lockers", []):
		if not item is Dictionary:
			continue
		var locker_mesh := _boxes_mesh([
			[Vector3(0.0, 1.15, 0.0), Vector3(0.9, 2.3, 0.5)],
			[Vector3(0.0, 1.17, 0.26), Vector3(0.82, 2.12, 0.035)],
			[Vector3(0.29, 1.17, 0.29), Vector3(0.035, 0.08, 0.04)],
		])
		var locker_node := _add_mesh(
			parent,
			locker_mesh,
			materials["locker"],
			Vector3(float(item.get("x", 0.0)), 0.0, float(item.get("z", 0.0))),
			float(item.get("rotY", 0.0)),
			str(item.get("id", "Locker"))
		)
		_add_interaction(locker_node, "native_locker", item)

	for item in data.get("pickups", []):
		if not item is Dictionary:
			continue
		var marker := MeshInstance3D.new()
		marker.name = str(item.get("id", "PickupMarker"))
		var sphere := SphereMesh.new()
		sphere.radius = 0.2
		sphere.height = 0.4
		marker.mesh = sphere
		marker.material_override = materials["pickup"]
		marker.position = Vector3(float(item.get("x", 0.0)), float(item.get("y", 1.0)), float(item.get("z", 0.0)))
		parent.add_child(marker)
		_add_interaction(marker, "native_pickup", item)

	for item in data.get("seats", []):
		if not item is Dictionary:
			continue
		var seat := Node3D.new()
		seat.name = str(item.get("id", "Seat"))
		seat.position = Vector3(float(item.get("x", 0.0)), float(item.get("seatY", 0.45)), float(item.get("z", 0.0)))
		parent.add_child(seat)
		_add_interaction(seat, "native_seat", item)

	_add_seated_students(parent, data.get("seats", []))


static func _make_material(
	color: Color,
	texture_name: String = "",
	texture_scale: float = 0.5,
	roughness: float = 0.9,
	metallic: float = 0.0
) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	material.metallic = metallic
	material.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	material.texture_repeat = true
	material.uv1_scale = Vector3(texture_scale, texture_scale, texture_scale)
	if not texture_name.is_empty():
		var texture_path := "res://assets/textures/%s" % texture_name
		if ResourceLoader.exists(texture_path):
			material.albedo_texture = load(texture_path) as Texture2D
	return material


static func _add_seated_students(parent: Node3D, seats: Array) -> void:
	var avatar_names := ["ananya", "arjun", "kabir", "meera", "rohan", "zoya"]
	for seat_index in range(0, seats.size(), 30):
		var seat: Variant = seats[seat_index]
		if not seat is Dictionary:
			continue
		var avatar_index := int(seat_index / 30) % avatar_names.size()
		var avatar_name: String = avatar_names[avatar_index]
		var avatar_path := "res://assets/people/%s.glb" % avatar_name
		if not ResourceLoader.exists(avatar_path):
			push_error("Classmate character model not found: %s" % avatar_path)
			return
		var packed_avatar := load(avatar_path) as PackedScene
		if packed_avatar == null:
			push_error("Classmate character model is not a PackedScene: %s" % avatar_path)
			return
		var avatar := packed_avatar.instantiate()
		if not avatar is Node3D:
			avatar.queue_free()
			push_error("Classmate character model root is not Node3D: %s" % avatar_path)
			return
		var classmate := Node3D.new()
		classmate.name = "Classmate_%02d" % seat_index
		classmate.position = Vector3(float(seat.get("x", 0.0)), 0.0, float(seat.get("z", 0.0)))
		classmate.rotation.y = float(seat.get("faceYaw", 0.0))
		classmate.add_to_group("native_student")
		parent.add_child(classmate)
		var visual := Node3D.new()
		visual.name = "CharacterModel"
		classmate.add_child(visual)
		visual.add_child(avatar)
		if not _fit_avatar(visual, 1.65):
			push_error("Classmate character model has no usable 3D mesh: %s" % avatar_path)
			classmate.queue_free()
			return
		_play_sitting_animation(avatar)


static func _fit_avatar(visual: Node3D, target_height: float) -> bool:
	var mesh_instances := visual.find_children("*", "MeshInstance3D", true, false)
	if mesh_instances.is_empty():
		return false
	var bounds := AABB()
	var has_bounds := false
	for skeleton_node in visual.find_children("*", "Skeleton3D", true, false):
		var skeleton := skeleton_node as Skeleton3D
		var to_visual := visual.global_transform.affine_inverse() * skeleton.global_transform
		for bone_index in range(skeleton.get_bone_count()):
			var point := to_visual * skeleton.get_bone_global_pose(bone_index).origin
			if has_bounds:
				bounds = bounds.expand(point)
			else:
				bounds = AABB(point, Vector3.ZERO)
				has_bounds = true
	if not has_bounds:
		for mesh_node in mesh_instances:
			var mesh_instance := mesh_node as MeshInstance3D
			if mesh_instance.mesh == null:
				continue
			var mesh_bounds := mesh_instance.get_aabb()
			var to_visual := visual.global_transform.affine_inverse() * mesh_instance.global_transform
			for x in [mesh_bounds.position.x, mesh_bounds.end.x]:
				for y in [mesh_bounds.position.y, mesh_bounds.end.y]:
					for z in [mesh_bounds.position.z, mesh_bounds.end.z]:
						var point := to_visual * Vector3(x, y, z)
						if has_bounds:
							bounds = bounds.expand(point)
						else:
							bounds = AABB(point, Vector3.ZERO)
							has_bounds = true
	if not has_bounds or bounds.size.y <= 0.1:
		return false
	var fit_scale := target_height / bounds.size.y
	visual.scale = Vector3.ONE * fit_scale
	visual.position.y = -bounds.position.y * fit_scale
	return true


static func _play_sitting_animation(root: Node) -> void:
	for animation_player in root.find_children("*", "AnimationPlayer", true, false):
		for animation_name in animation_player.get_animation_list():
			if str(animation_name).to_lower().contains("sit"):
				animation_player.get_animation(animation_name).loop_mode = Animation.LOOP_LINEAR
				animation_player.play(animation_name)
				return


static func _wall_material(kind: String, materials: Dictionary) -> Material:
	match kind:
		"fence":
			return materials["fence"]
		"low_desk", "counter":
			return materials["desk"]
		"glass_wall":
			return materials["glass"]
		"pillar":
			return materials["pillar"]
		_:
			return materials["wall"]


static func _add_box(parent: Node3D, center: Vector3, size: Vector3, material: Material, node_name: String) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	instance.name = node_name
	instance.mesh = _box_mesh(size)
	instance.material_override = material
	instance.position = center
	parent.add_child(instance)
	return instance


static func _add_solid_box(parent: Node3D, center: Vector3, size: Vector3, material: Material, node_name: String) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.name = node_name
	body.position = center
	var instance := MeshInstance3D.new()
	instance.name = "Visual"
	instance.mesh = _box_mesh(size)
	instance.material_override = material
	body.add_child(instance)
	var collision := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	collision.shape = shape
	body.add_child(collision)
	parent.add_child(body)
	return body


static func _add_mesh(parent: Node3D, mesh: ArrayMesh, material: Material, position: Vector3, yaw: float, node_name: String) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	instance.name = node_name
	instance.mesh = mesh
	instance.material_override = material
	instance.position = position
	instance.rotation.y = yaw
	parent.add_child(instance)
	return instance


static func _add_interaction(node: Node, group_name: String, definition: Dictionary) -> void:
	node.add_to_group(group_name)
	node.set_meta("native_def", definition.duplicate(true))


static func _box_mesh(size: Vector3) -> ArrayMesh:
	return _boxes_mesh([[Vector3.ZERO, size]])


static func _boxes_mesh(boxes: Array) -> ArrayMesh:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var face_normals := [
		Vector3(0.0, 0.0, 1.0),
		Vector3(0.0, 0.0, -1.0),
		Vector3(1.0, 0.0, 0.0),
		Vector3(-1.0, 0.0, 0.0),
		Vector3(0.0, 1.0, 0.0),
		Vector3(0.0, -1.0, 0.0),
	]
	var face_corners := [
		[Vector3(-1, -1, 1), Vector3(1, -1, 1), Vector3(1, 1, 1), Vector3(-1, 1, 1)],
		[Vector3(1, -1, -1), Vector3(-1, -1, -1), Vector3(-1, 1, -1), Vector3(1, 1, -1)],
		[Vector3(1, -1, 1), Vector3(1, -1, -1), Vector3(1, 1, -1), Vector3(1, 1, 1)],
		[Vector3(-1, -1, -1), Vector3(-1, -1, 1), Vector3(-1, 1, 1), Vector3(-1, 1, -1)],
		[Vector3(-1, 1, 1), Vector3(1, 1, 1), Vector3(1, 1, -1), Vector3(-1, 1, -1)],
		[Vector3(-1, -1, -1), Vector3(1, -1, -1), Vector3(1, -1, 1), Vector3(-1, -1, 1)],
	]
	var triangle_order := [0, 1, 2, 0, 2, 3]
	for box in boxes:
		var center: Vector3 = box[0]
		var size: Vector3 = box[1]
		for face_index in range(6):
			var corners: Array = face_corners[face_index]
			for corner_index in triangle_order:
				surface.set_normal(face_normals[face_index])
				var corner: Vector3 = corners[corner_index]
				var uv := Vector2.ZERO
				if face_index < 2:
					uv = Vector2(corner.x * size.x, corner.y * size.y) * 0.5
				elif face_index < 4:
					uv = Vector2(corner.z * size.z, corner.y * size.y) * 0.5
				else:
					uv = Vector2(corner.x * size.x, corner.z * size.z) * 0.5
				surface.set_uv(uv)
				surface.add_vertex(center + corner * size * 0.5)
	var mesh := surface.commit()
	return mesh
