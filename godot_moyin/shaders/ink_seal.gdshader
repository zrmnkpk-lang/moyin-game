shader_type spatial;
render_mode blend_mix, cull_disabled, unshaded;

uniform float seal_alpha : hint_range(0.0, 1.0) = 0.88;

void fragment() {
	vec2 uv = UV;
	float swirl = sin(uv.x * 11.0 + TIME * 2.4) * cos(uv.y * 7.0 - TIME * 1.9);
	float wisps = smoothstep(-0.35, 0.78, swirl + sin((uv.x + uv.y) * 9.0 + TIME * 3.1) * 0.45);
	float edge_fade = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x) * smoothstep(0.0, 0.15, uv.y) * smoothstep(1.0, 0.82, uv.y);

	vec3 ink_c = vec3(0.07, 0.07, 0.09);
	vec3 red_c = vec3(0.76, 0.13, 0.09);
	ALBEDO = mix(ink_c, red_c, wisps * 0.62);
	ALPHA = clamp((0.52 + 0.44 * wisps) * edge_fade * seal_alpha, 0.0, 0.94);
}
