import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

/** R1.glb 的站点 URL（frontend/models/ 经构建钩子注入 site/models/）。 */
const MODEL_URL = "./models/R1/models/R1.glb";

/** Draco 解码器目录（hooks/threejs.py 注入的 vendored 副本）。 */
const DRACO_DECODER_PATH = "./javascripts/vendor/three/examples/jsm/libs/draco/gltf/";

/** 归一化后模型的最大边长（世界单位），便于相机取景。 */
const TARGET_SIZE = 2.6;

/**
 * 加载 R1.glb（Draco 压缩），把模型归一化到原点附近并返回。
 * @returns {Promise<THREE.Object3D>} gltf.scene
 */
export function loadR1Model() {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_DECODER_PATH);

  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  return loader.loadAsync(MODEL_URL).then((gltf) => {
    const model = gltf.scene;

    // 以包围盒为基准：居中到原点，并缩放到 TARGET_SIZE 尺寸
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = TARGET_SIZE / maxDim;

    model.scale.setScalar(scale);
    model.position.copy(center).multiplyScalar(-scale);

    // Draco 解码器用完即弃，释放 wasm 资源
    draco.dispose();

    return model;
  });
}
