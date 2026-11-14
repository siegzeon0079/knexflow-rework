import * as THREE from '../vendor/knex-studio/vendor/three.module.js';
import { roverModel } from '../vendor/knex-studio/playground.js';

const TYPE_MAP = {
  motor_standard: 'm-blue',
  wheel_standard: 'h-spoked50',
  conn_8way: 'c-white',
  conn_3d_purple: 'c-purple',
  rod_green: 'r-green',
  rod_white: 'r-white',
  rod_blue: 'r-blue',
  rod_yellow: 'r-yellow',
  rod_red: 'r-red',
  rod_gray: 'r-gray',
  control_box: 'c-blue',
  sensor_ultrasonic: 'c-lgray',
  sensor_button: 'c-red',
  sensor_light_color: 'c-yellow'
};

/**
 * Converts a K'NEX Flow CAD Subsystem JSON into a knex-studio v1 model.
 * Differential-drive rovers map to a mechanically snapped K'NEX Studio roverModel()
 * so wheels, axles, and motors actually work in 3D and Drive Mode.
 */
export function convertFlowCadToKnexStudio(flowJson) {
  if (flowJson?.metadata?.drivetrain === 'differential_drive') {
    const snapped = roverModel();
    snapped.format = 'knex-studio';
    snapped.version = 1;
    snapped.name = `${flowJson.name || 'Classroom Rover'} (Snapped 3D)`;
    return snapped;
  }

  const parts = [];
  const controller = [];

  for (const src of flowJson.parts || []) {
    const mappedType = TYPE_MAP[src.type] || 'c-gray';
    const pos = Array.isArray(src.position) ? [...src.position] : [0, 20, 0];
    const rot = Array.isArray(src.rotation) ? src.rotation : [0, 0, 0];
    const euler = new THREE.Euler(
      THREE.MathUtils.degToRad(rot[0] || 0),
      THREE.MathUtils.degToRad(rot[1] || 0),
      THREE.MathUtils.degToRad(rot[2] || 0)
    );
    const quat = new THREE.Quaternion().setFromEuler(euler).toArray();

    parts.push({
      id: src.id,
      type: mappedType,
      pos,
      quat,
      grounded: src.type === 'control_box' || src.type === 'motor_standard'
    });

    if (src.type === 'motor_standard') {
      const port = String(src.port || '').toUpperCase();
      controller.push({
        motorId: src.id,
        channel: port === 'A' ? 'left' : port === 'B' ? 'right' : 'aux',
        forward: port === 'B' ? 'KeyE' : 'KeyQ',
        reverse: port === 'B' ? 'KeyD' : 'KeyA',
        invert: false
      });
    }
  }

  return {
    format: 'knex-studio',
    version: 1,
    name: `${flowJson.name || 'Flow CAD Model'} (Flow Preview)`,
    parts,
    links: [],
    controller
  };
}
