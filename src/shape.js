const DEFAULT_MATERIAL = {
    Ka: 0.3,
    Kd: 0.5,
    Ks: 0.5,
    alpha: 10.0,
    color: [0.5, 0.5, 0.5],
    bumpOn: false,
};

class Shape {
    constructor(gl, program, geometry) {
        if (geometry.vertices.length % 3 !== 0) throw new Error("vertices not multiple of 3");

        this.gl = gl;
        this.index_count = geometry.indices.length;
        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);

        const attributes = [
            ["aPosition", geometry.vertices, 3],
            ["aColor", geometry.colors, 3],
            ["aNormal", geometry.normals, 3],
            ["aTexCoord", geometry.tex_coords, 2],
            ["aTangent", geometry.tangents, 3],
        ];
        for (const [name, data, size] of attributes) {
            gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(program, name);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        }

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geometry.indices), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
    }

    draw(uniforms, material, texture_info, world) {
        const gl = this.gl;
        const m = { ...DEFAULT_MATERIAL, ...material };
        const has_texture = !!(texture_info && texture_info.texOn);

        if (has_texture) {
            if (texture_info.isVideo) update_video_texture(gl, texture_info);
            if (m.textureScale) gl.uniform2fv(uniforms.uTexScale, m.textureScale);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture_info.texture);
        }

        gl.uniformMatrix4fv(uniforms.uMTM, false, world);
        gl.uniform1f(uniforms.uKa, m.Ka);
        gl.uniform1f(uniforms.uKd, m.Kd);
        gl.uniform1f(uniforms.uKs, m.Ks);
        gl.uniform1f(uniforms.uAlpha, m.alpha);
        gl.uniform1i(uniforms.uBumpOn, m.bumpOn ? 1 : 0);
        gl.uniform1i(uniforms.uTexOn, has_texture ? 1 : 0);
        gl.uniform3fv(uniforms.uMaterialColor, m.color);

        gl.bindVertexArray(this.vao);
        gl.drawElements(gl.TRIANGLES, this.index_count, gl.UNSIGNED_SHORT, 0);
        gl.bindVertexArray(null);
    }
}

function make_shape(gl, program, geometry_func, base_color = [1.0, 1.0, 1.0]) {
    const geo = geometry_func();
    const vertex_count = geo.vertices.length / 3;
    geo.colors = generate_colors(base_color, vertex_count);
    geo.tex_coords ??= new Float32Array(vertex_count * 2);
    geo.tangents ??= new Float32Array(vertex_count * 3);
    geo.normals ??= new Float32Array(vertex_count * 3);
    return new Shape(gl, program, geo);
}

// Textures: images load asynchronously; .webm sources become looping video textures
// that are re-uploaded each time they are drawn.
function create_texture(gl, src) {
    const texture = gl.createTexture();
    const info = { texture, texOn: true, isVideo: false, video: null };

    if (src.endsWith(".webm")) {
        const video = document.createElement("video");
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.playsInline = true;
        video.src = src;
        video.addEventListener("canplay", () => video.play());
        info.video = video;
        info.isVideo = true;

        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return info;
    }

    const image = new Image();
    image.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    };
    image.src = src;
    return info;
}

function update_video_texture(gl, info) {
    if (info.video.readyState < 2) return;
    gl.bindTexture(gl.TEXTURE_2D, info.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, info.video);
}
