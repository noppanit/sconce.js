import type { Camera, ColorRepresentation, Material, MeshStandardMaterial, Object3D, Scene, Texture, Vector3, WebGLRenderer, WebGLRenderTarget, DataArrayTexture } from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface LightState { on: boolean; power: number; color: string }
/** true or false, a strength (1 is as baked), or any of the three together. */
export type LightChange = boolean | number | { on?: boolean; power?: number; color?: ColorRepresentation | [number, number, number] };

export interface Room {
  model: Object3D;
  /** The names of the lights, as in Blender. */
  lights: string[];
  get(name: string): LightState;
  set(name: string, change: LightChange): Room;
  toggle(name: string): Room;
  /** Let something you add yourself reflect the room and be lit by it. */
  include(object: Object3D): Room;
  /** Something in the room moved: take new reflections before the next frame. */
  refresh(): Room;
  /** Draw one frame. Call it instead of renderer.render. */
  render(camera: Camera, options?: { draw?: () => void; busy?: boolean }): void;
  dispose(): void;
}
export interface RoomOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  loader?: GLTFLoader;
  /** Seconds a light takes to change. Default 0.6; always 0 for people who ask for less motion. */
  fade?: number;
  /** Let surfaces reflect the room. Default true. */
  reflections?: boolean;
  /** Refine the picture while nothing moves. Default true. */
  sharpen?: boolean;
  /** Set the renderer to Blender's AgX look and the scene's exposure. Default true. */
  film?: boolean;
}
export function loadRoom(folder: string, options: RoomOptions): Promise<Room>;

export interface Still { readonly count: number; readonly done: boolean; wake(): void; draw(camera: Camera, draw: () => void, busy?: boolean): void; dispose(): void }
/** The sharper picture at rest on its own, for any three.js scene. */
export function createStill(options: { renderer: WebGLRenderer; scene: Scene; frames?: number }): Still;

export class Switches {
  constructor(notes: { name: string; scale: number[] }[]);
  readonly power: Vector3[];
  readonly names: string[];
  get(name: string): LightState;
  set(name: string, change: LightChange): void;
  now(name: string): Vector3;
  step(seconds: number, fade: number): boolean;
}
export function useBakedLight(material: MeshStandardMaterial, uniforms: { bakedLight: { value: Texture }; bakedPower: { value: Vector3[] }; bakedCount: { value: number } }): void;
export function useRoomBox(material: Material, uniforms: { boxLow: { value: Vector3 }; boxHigh: { value: Vector3 }; boxFrom: { value: Vector3 } }): void;
/** GLSL: vec3 boxRay(vec3 at, vec3 ray, vec3 low, vec3 high, vec3 from), to look up a capture from your own shader. */
export const BOX_RAY: string;
export function stackPictures(images: ImageBitmap[]): DataArrayTexture;
export function captureRoom(renderer: WebGLRenderer, scene: Scene, from: Vector3, options?: { size?: number; near?: number; far?: number }): WebGLRenderTarget;
/** The same in seven steps, one for each call of next(), to spread over frames. The last returns the result; return() gives up. Start again if the graphics restart in between. */
export function captureSteps(renderer: WebGLRenderer, scene: Scene, from: Vector3, options?: { size?: number; near?: number; far?: number }): Generator<void, WebGLRenderTarget, void>;
/** Free the graphics memory that captures share, when you need no more of them. loadRoom's dispose does it for you. */
export function forgetCaptures(renderer: WebGLRenderer): void;

/** The widest picture a device like this should hold; Infinity where any size is fine. */
export function textureLimit(device?: { deviceMemory?: number; coarsePointer?: boolean; screenWidth?: number; screenHeight?: number; maxTextureSize?: number }): number;
/** The same for the device this runs on. */
export function deviceTextureLimit(renderer: WebGLRenderer): number;
/** Make a GLTFLoader scale down pictures wider or higher than `limit` as it loads them. Returns the loader. */
export function limitTextures(loader: GLTFLoader, limit: number): GLTFLoader;
/** A copy of the picture at most `limit` wide and high, or the picture itself if it already fits. */
export function shrinkImage<T extends ImageBitmap | HTMLImageElement | HTMLCanvasElement>(image: T, limit: number): Promise<T | ImageBitmap | HTMLCanvasElement>;
/** Send a texture to the graphics card over several frames. Do not draw with it until this is done. `budget` is in milliseconds a frame, shared by all that are sent to one renderer. They take turns, so a `frame` of your own must always settle. */
export function uploadGently(renderer: WebGLRenderer, texture: Texture, options?: { rows?: number; budget?: number; frame?: () => Promise<unknown> }): Promise<void>;
