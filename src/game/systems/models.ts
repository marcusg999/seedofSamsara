/**
 * Generated meshes, loaded and made safe to use in a scene.
 *
 * Human figures built from primitives read as toys to a blind critic — dolls
 * in a bed, a ball on a sofa, pawns on a ramp — so where a scene's subject is a
 * person, it uses a sculpted mesh generated for it (`src/assets/models/`, made
 * with Higgsfield from a reference image: see research/lore-bible.md § 14).
 *
 * Every geometry, material and texture the file brings in is registered with
 * the scene's tracker, so it is disposed when the scene unloads (CLAUDE.md §
 * three.js discipline). A model that fails to load resolves to `undefined`
 * and the scene keeps its own procedural stand-in: an asset problem must never
 * become a console error the gate fails on, or a scene with nothing in it.
 */
import { Box3, Group, InstancedMesh, Matrix4, Mesh, Vector3, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ResourceTracker } from '../disposal';

/** A loaded mesh, typed: `instanceof Mesh` alone narrows to Mesh<any, any>. */
type SceneMesh = Mesh;

function trackMaterial(tracker: ResourceTracker, material: Material): void {
  tracker.track(material);
  for (const value of Object.values(material)) {
    if (value !== null && typeof value === 'object' && (value as { isTexture?: boolean }).isTexture === true) {
      tracker.track(value as Texture);
    }
  }
}

export async function loadModel(tracker: ResourceTracker, url: string): Promise<Group | undefined> {
  try {
    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    root.traverse((object: Object3D) => {
      if (object instanceof Mesh) {
        const mesh = object as SceneMesh;
        tracker.track(mesh.geometry);
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          trackMaterial(tracker, material);
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    const holder = new Group();
    holder.add(root);
    return holder;
  } catch {
    return undefined;
  }
}

/**
 * Scale and move a model so its bounding box fits `size` (metres, per axis,
 * keeping proportions: the smallest fit wins) with its base centred on `at`.
 */
export function fitModel(model: Object3D, size: Vector3, at: Vector3): void {
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model);
  const extent = box.getSize(new Vector3());
  const scale = Math.min(size.x / Math.max(extent.x, 1e-6), size.y / Math.max(extent.y, 1e-6), size.z / Math.max(extent.z, 1e-6));
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  const fitted = new Box3().setFromObject(model);
  const centre = fitted.getCenter(new Vector3());
  model.position.x += at.x - centre.x;
  model.position.z += at.z - centre.z;
  model.position.y += at.y - fitted.min.y;
}

/**
 * A crowd of one generated figure: each mesh in the model baked into a single
 * geometry (its node transforms applied), scaled to `height` with its feet at
 * the origin, turned by `yaw`, and drawn `count` times as an InstancedMesh.
 * The model's own materials are reused, so they stay tracked by `loadModel`.
 */
export function instancedFrom(tracker: ResourceTracker, model: Object3D, count: number, height: number, yaw: number): InstancedMesh[] {
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model);
  const scale = height / Math.max(1e-6, box.max.y - box.min.y);
  const centre = box.getCenter(new Vector3());
  const normalise = new Matrix4()
    .makeRotationY(yaw)
    .multiply(new Matrix4().makeScale(scale, scale, scale))
    .multiply(new Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  const crowd: InstancedMesh[] = [];
  model.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }
    const mesh = object as SceneMesh;
    const geometry = tracker.track(mesh.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(normalise, mesh.matrixWorld)));
    const instanced = new InstancedMesh(geometry, mesh.material, count);
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    instanced.frustumCulled = false;
    crowd.push(instanced);
  });
  return crowd;
}
