const DEFAULT_MATERIAL = {
    Ka: 0.3,
    Kd: 0.5,
    Ks: 0.5,
    alpha: 10.0,
    color: [0.5, 0.5, 0.5],
    bumpOn: false,
    textureScale: [1.0, 1.0],
};

// material objects -> material with defaults filled in, resolved once
const resolved_materials = new WeakMap();

function resolve_material(material) {
    if (!material) return DEFAULT_MATERIAL;
    let m = resolved_materials.get(material);
    if (!m) {
        m = { ...DEFAULT_MATERIAL, ...material };
        resolved_materials.set(material, m);
    }
    return m;
}

const NO_EMISSION = new Float32Array(3);

class Shape {
    constructor(gl, program, geometry) {
        if (geometry.vertices.length % 3 !== 0) throw new Error("vertices not multiple of 3");

        this.gl = gl;
        this.index_count = geometry.indices.length;
        this.vao = gl.createVertexArray();
        this.buffers = [];
        gl.bindVertexArray(this.vao);

        const attributes = [
            ["aPosition", geometry.vertices, 3],
            ["aColor", geometry.colors, 3],
            ["aNormal", geometry.normals, 3],
            ["aTexCoord", geometry.tex_coords, 2],
            ["aTangent", geometry.tangents, 3],
        ];
        for (const [name, data, size] of attributes) {
            gl.bindBuffer(gl.ARRAY_BUFFER, this.create_buffer());
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(program, name);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        }

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.create_buffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geometry.indices), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
    }

    create_buffer() {
        const buffer = this.gl.createBuffer();
        this.buffers.push(buffer);
        return buffer;
    }

    dispose() {
        this.buffers.forEach(buffer => this.gl.deleteBuffer(buffer));
        this.gl.deleteVertexArray(this.vao);
        this.buffers = [];
    }

    draw(uniforms, material, texture_info, world, normal_matrix, emissive = NO_EMISSION, opacity = 1.0) {
        const gl = this.gl;
        const m = resolve_material(material);
        const has_texture = !!(texture_info && texture_info.texOn);

        if (has_texture) {
            if (texture_info.isVideo) update_video_texture(gl, texture_info);
            gl.uniform2fv(uniforms.uTexScale, m.textureScale);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture_info.texture);
        }

        gl.uniformMatrix4fv(uniforms.uMTM, false, world);
        gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normal_matrix);
        gl.uniform1f(uniforms.uKa, m.Ka);
        gl.uniform1f(uniforms.uKd, m.Kd);
        gl.uniform1f(uniforms.uKs, m.Ks);
        gl.uniform1f(uniforms.uAlpha, m.alpha);
        gl.uniform1i(uniforms.uBumpOn, m.bumpOn ? 1 : 0);
        gl.uniform1i(uniforms.uTexOn, has_texture ? 1 : 0);
        gl.uniform3fv(uniforms.uMaterialColor, m.color);
        gl.uniform3fv(uniforms.uEmissive, emissive);
        gl.uniform1f(uniforms.uOpacity, opacity);

        gl.bindVertexArray(this.vao);
        gl.drawElements(gl.TRIANGLES, this.index_count, gl.UNSIGNED_SHORT, 0);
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

// Textures start as a 1x1 placeholder of `placeholder` (RGBA 0-255) so the scene can render
// before images finish downloading. .webm sources become looping video textures.
function create_texture(gl, src, placeholder = [255, 255, 255, 255]) {
    const texture = gl.createTexture();
    const info = { texture, texOn: true, isVideo: false, video: null, newFrame: false, allocated: false };

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(placeholder));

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

        // re-upload only when the video has actually produced a new frame
        if ("requestVideoFrameCallback" in video) {
            const on_frame = () => {
                info.newFrame = true;
                video.requestVideoFrameCallback(on_frame);
            };
            video.requestVideoFrameCallback(on_frame);
        } else {
            info.alwaysUpload = true;
        }

        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return info;
    }

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    const image = new Image();
    image.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    };
    image.src = src;
    return info;
}

function update_video_texture(gl, info) {
    if (info.video.readyState < 2) return;
    if (!info.newFrame && !info.alwaysUpload && info.allocated) return;

    gl.bindTexture(gl.TEXTURE_2D, info.texture);
    if (info.allocated) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, info.video);
    } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, info.video);
        info.allocated = true;
    }
    info.newFrame = false;
}

// Bakes axis-aligned boxes ({ center, halfSize, textureScale }) into one geometry,
// so a whole field of boxes can be drawn with a single draw call.
function merged_box_geometry(boxes) {
    const cube = cube_data();
    const per_box = cube.vertices.length / 3;
    if (boxes.length * per_box > 65536) throw new Error("too many boxes for 16-bit indices");

    const vertices = [], normals = [], tex_coords = [], tangents = [], indices = [];
    boxes.forEach(({ center, halfSize, textureScale = [1, 1] }, b) => {
        for (let v = 0; v < per_box; v++) {
            for (let k = 0; k < 3; k++) {
                vertices.push(cube.vertices[v * 3 + k] * halfSize[k] + center[k]);
                normals.push(cube.normals[v * 3 + k]);
                tangents.push(cube.tangents[v * 3 + k] * halfSize[k]);
            }
            tex_coords.push(cube.tex_coords[v * 2] * textureScale[0], cube.tex_coords[v * 2 + 1] * textureScale[1]);
        }
        for (const i of cube.indices) indices.push(i + b * per_box);
    });

    return { vertices, normals, tex_coords, tangents, indices };
}
