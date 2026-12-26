import {
  BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial,
  PlaneGeometry,
} from 'three';
// A relative path, so the same line works in the browser (/shared/...) and in the Node.js tests.
import { ROOM } from '../../shared/geometry.js';

// The fixed living room (business rule BR-03), in metres.
// Origin: the centre of the floor. X is the width, Y is up, Z is the depth.
export { ROOM };

// Builds the floor, four walls and the ceiling as six separate flat surfaces. Each one is a plane that
// faces the inside of the room, so from outside you can look in like a dolls' house. No two surfaces
// lie in the same plane, which avoids the flicker ("z-fighting") that overlapping surfaces cause.
export function buildRoom() {
  const room = new Group();
  room.name = 'room';
  const { width, depth, height } = ROOM;

  const wallMaterial = new MeshStandardMaterial({
    color: 0xd9d2c5,
    // Push the walls very slightly back so the outline lines on their edges are drawn cleanly on top.
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });

  function surface(name, w, h, material, position, rotation) {
    const mesh = new Mesh(new PlaneGeometry(w, h), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    room.add(mesh);
  }

  // A plane faces +Z by default. The rotations turn each one to face into the room.
  surface('floor', width, depth, new MeshStandardMaterial({ color: 0x8a7458 }), [0, 0, 0], [-Math.PI / 2, 0, 0]);
  surface('ceiling', width, depth, wallMaterial, [0, height, 0], [Math.PI / 2, 0, 0]);
  surface('wall-back', width, height, wallMaterial, [0, height / 2, -depth / 2], [0, 0, 0]);
  surface('wall-front', width, height, wallMaterial, [0, height / 2, depth / 2], [0, Math.PI, 0]);
  surface('wall-left', depth, height, wallMaterial, [-width / 2, height / 2, 0], [0, Math.PI / 2, 0]);
  surface('wall-right', depth, height, wallMaterial, [width / 2, height / 2, 0], [0, -Math.PI / 2, 0]);

  const outline = new LineSegments(
    new EdgesGeometry(new BoxGeometry(width, height, depth)),
    new LineBasicMaterial({ color: 0x6f6454 }));
  outline.position.y = height / 2;
  outline.name = 'outline';
  room.add(outline);

  return room;
}
