shader_type spatial;
render_mode blend_mix, cull_back, depth_draw_opaque;

uniform vec3 shallow_color : source_color = vec3(0.45, 0.53, 0.52);
uniform vec3 deep_color : source_color = vec3(0.24, 0.31, 0.33);
uniform vec3 foam_color : source_color = vec3(0.92, 0.89, 0.82);

void fragment() {
	vec2 uv = UV * vec2(1.0, 7.0);
	float w1 = sin(uv.y * 6.5 - TIME * 2.1 + sin(uv.x * 5.0) * 1.4);
	float w2 = sin(uv.y * 12.0 - TIME * 3.2 - uv.x * 7.5);
	float ripple = smoothstep(0.62, 0.96, (w1 + w2) * 0.5);
	float bank = 1.0 - smoothstep(0.0, 0.14, min(UV.x, 1.0 - UV.x));

	vec3 col = mix(deep_color, shallow_color, 0.45 + 0.35 * sin(uv.y * 2.4 - TIME));
	col = mix(col, foam_color, clamp(ripple * 0.42 + bank * 0.55, 0.0, 0.85));

	ALBEDO = col;
	ROUGHNESS = 0.22;
	METALLIC = 0.08;
	ALPHA = 0.82;
}
