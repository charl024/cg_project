// Phong materials: Ka, Kd, Ks, alpha, color, bumpOn, optional textureScale.
// Unspecified values fall back to DEFAULT_MATERIAL in shape.js.

function colorconvert(r, g, b) {
    return [r / 255, g / 255, b / 255];
}

const grass_material = {
    Kd: 1.0,
    Ks: 0.5,
    alpha: 10.0,
    color: colorconvert(38, 255, 28),
    bumpOn: true
};

const snow_material = {
    Kd: 0.3,
    Ks: 0.3,
    alpha: 1.0,
    color: colorconvert(240, 240, 240),
    bumpOn: false
};

const lava_material = {
    Ka: 0.6,
    Kd: 0.4,
    Ks: 1.2,
    alpha: 50.0,
    color: colorconvert(255, 90, 10),
    bumpOn: false,
    textureScale: [1.0, 1.0]
};

const blue_material = {
    Kd: 0.2,
    Ks: 0.05,
    alpha: 50.0,
    color: colorconvert(130, 130, 235),
    bumpOn: true
};

const metal_gray_material = {
    Kd: 0.2,
    Ks: 0.9,
    alpha: 1000.0,
    color: colorconvert(128, 128, 128),
    bumpOn: true
};

const metal_red_material = {
    Kd: 0.2,
    Ks: 0.9,
    alpha: 1000.0,
    color: colorconvert(244, 0, 0),
    bumpOn: true,
    textureScale: [1.0, 6.0]
};

const metal_blue_material = {
    Kd: 0.3,
    Ks: 0.9,
    alpha: 500.0,
    color: colorconvert(0, 100, 255),
    bumpOn: true
};

const goal_arrow_green_material = {
    Kd: 0.1,
    Ks: 0.9,
    alpha: 1.0,
    color: colorconvert(60, 255, 0),
    bumpOn: false
};

const goal_arrow_yellow_material = {
    Kd: 0.1,
    Ks: 0.9,
    alpha: 1.0,
    color: colorconvert(255, 179, 0),
    bumpOn: false
};

const shadow_material = {
    Ka: 0.0,
    Kd: 0.0,
    Ks: 0.0,
    color: [0.0, 0.0, 0.0],
    bumpOn: false
};

// passenger figure
const passenger_skin_material = {
    Ka: 0.4,
    Kd: 0.7,
    Ks: 0.1,
    alpha: 8.0,
    color: colorconvert(240, 190, 150),
    bumpOn: false
};

const passenger_shirt_materials = [
    [230, 60, 60], [60, 120, 230], [250, 250, 250], [150, 80, 200], [40, 190, 170]
].map(([r, g, b]) => ({ Ka: 0.4, Kd: 0.7, Ks: 0.2, alpha: 10.0, color: colorconvert(r, g, b), bumpOn: false }));

// taxi
const taxi_paint_material = {
    Ka: 0.3,
    Kd: 0.7,
    Ks: 0.4,
    alpha: 20.0,
    color: [1.0, 0.9, 0.0],
    bumpOn: false
};

const taxi_windshield_material = {
    Ka: 0.2,
    Kd: 0.3,
    Ks: 0.9,
    alpha: 100.0,
    color: [0.2, 0.3, 0.4],
    bumpOn: false
};

const taxi_sign_material = {
    Ka: 0.5,
    Kd: 0.6,
    Ks: 0.3,
    alpha: 10.0,
    color: [1.0, 0.5, 0.0],
    bumpOn: false
};

const taxi_tire_material = {
    Ka: 0.2,
    Kd: 0.4,
    Ks: 0.2,
    alpha: 5.0,
    color: [0.1, 0.1, 0.1],
    bumpOn: false
};

const thrust_flame_material = {
    Ka: 0.8,
    Kd: 0.6,
    Ks: 0.3,
    alpha: 10.0,
    color: [1.0, 0.4, 0.0],
    bumpOn: false
};

const side_flame_material = {
    Ka: 0.8,
    Kd: 0.6,
    Ks: 0.3,
    alpha: 10.0,
    color: [1.0, 0.5, 0.1],
    bumpOn: false
};
