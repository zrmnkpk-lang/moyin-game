shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform sampler2D albedo_tex : source_color, hint_default_white;
uniform sampler2D normal_tex : hint_normal;
uniform sampler2D orm_tex : hint_default_white;
uniform float normal_scale : hint_range(0.0, 2.0) = 0.85;
uniform float roughness_val : hint_range(0.0, 1.0) = 0.88;
uniform float metallic_val : hint_range(0.0, 1.0) = 0.22;
uniform float ink_rim : hint_range(0.0, 1.0) = 0.36;
uniform float paper_rim : hint_range(0.0, 1.0) = 0.20;
uniform vec3 flash_color : source_color = vec3(0.75, 0.12, 0.08);
uniform float flash_amount : hint_range(0.0, 1.0) = 0.0;
uniform float wind_sway : hint_range(0.0, 0.5) = 0.0;
uniform bool use_instance_tint = false;
varying vec3 instance_tint;

void vertex() {
	instance_tint = use_instance_tint ? COLOR.rgb : vec3(1.0);
	if (wind_sway > 0.001) {
		vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
		float h_fac = clamp(VERTEX.y * 0.14, 0.0, 1.0);
		float wave = sin(TIME * 1.45 + wp.x * 0.42 + wp.z * 0.35) * wind_sway * h_fac * h_fac;
		VERTEX.x += wave;
		VERTEX.z += wave * 0.55;
	}
}

void fragment() {
	vec4 tex_c = texture(albedo_tex, UV);
	vec3 base_c = tex_c.rgb * albedo_color.rgb * instance_tint;
	vec3 orm = texture(orm_tex, UV).rgb;

	float ndv = clamp(abs(dot(normalize(NORMAL), normalize(VIEW))), 0.0, 1.0);
	float ink_edge = (1.0 - smoothstep(0.07, 0.36, ndv)) * ink_rim;
	float top_rim = (1.0 - smoothstep(0.08, 0.45, ndv)) * clamp(NORMAL.y * 0.6 + 0.4, 0.0, 1.0) * paper_rim;

	vec3 styled = mix(base_c, vec3(0.055, 0.058, 0.072), ink_edge);
	styled += vec3(0.92, 0.88, 0.78) * top_rim * (1.0 - ink_edge);

	ALBEDO = styled;
	ROUGHNESS = clamp(orm.g * roughness_val, 0.08, 1.0);
	METALLIC = clamp(orm.b * metallic_val, 0.0, 1.0);
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	NORMAL_MAP_DEPTH = normal_scale;
	EMISSION = flash_color * flash_amount;
}
