// The village itself: the map, building labels, ambient motion and the camera.

import * as Phaser from "phaser";
import { CELL_H, CELL_W, type CharacterManifest } from "../../../shared/characters.ts";
import { addAmbient } from "./ambient.ts";
import { createPlaceholderMap, MAP_TEXTURE } from "./placeholderMap.ts";
import { Residents, characterTexture } from "./residents.ts";
import { BUILDINGS, MAP_IMAGE, WORLD, doorOf } from "./villageData.ts";
import { buildWalkGrid, type WalkGrid } from "./walkGrid.ts";

const MAX_ZOOM = 4;
const CHARACTERS = "/village/characters";
const MANIFEST = "character-manifest";

/** Fired on the game's event emitter once the residents layer can take hub messages. */
export const RESIDENTS_READY = "residents-ready";
const KEY_PAN_SPEED = 520; // world pixels per second at zoom 1

export class VillageScene extends Phaser.Scene {
  walkGrid: WalkGrid = buildWalkGrid();
  residents?: Residents;
  /** Set by the page: called with the resident clicked, or null for empty ground. */
  onPick?: (id: string | null) => void;
  /** The resident the camera is keeping in view. */
  private following: string | null = null;
  private minZoom = 1;
  private gridOverlay?: Phaser.GameObjects.Graphics;
  private labels = new Map<string, Phaser.GameObjects.Text[]>();
  private labelScale = 0;
  private labelTop = 0;
  private allLabels = false;
  private hovered: string | null = null;
  private keys?: Record<"up" | "down" | "left" | "right" | "w" | "a" | "s" | "d", Phaser.Input.Keyboard.Key>;

  constructor() {
    super("village");
  }

  preload(): void {
    if (MAP_IMAGE) this.load.image(MAP_TEXTURE, MAP_IMAGE);
    // The manifest lists the character sheets; queue each one as soon as it arrives.
    this.load.json(MANIFEST, `${CHARACTERS}/manifest.json`);
    this.load.once(`filecomplete-json-${MANIFEST}`, (_key: string, _type: string, manifest: CharacterManifest) => {
      for (const character of manifest.characters) {
        this.load.spritesheet(characterTexture(character.id), `${CHARACTERS}/${character.id}.png`, {
          frameWidth: CELL_W,
          frameHeight: CELL_H,
        });
      }
    });
  }

  create(): void {
    if (!MAP_IMAGE) createPlaceholderMap(this, this.walkGrid);
    // The painting is larger than the world, so it is smoothed when shrunk
    // rather than sampled pixel-by-pixel, which would make it shimmer.
    if (MAP_IMAGE) this.textures.get(MAP_TEXTURE).setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.add.image(0, 0, MAP_TEXTURE).setOrigin(0).setDisplaySize(WORLD.width, WORLD.height);

    addAmbient(this, MAP_IMAGE !== null);
    this.addLabels();
    this.setUpCamera();

    const manifest = this.cache.json.get(MANIFEST) as CharacterManifest | undefined;
    const characters = manifest?.characters ?? [];
    // Sheets are drawn smaller than they are stored, so smooth them like the map.
    for (const character of characters) {
      const key = characterTexture(character.id);
      if (this.textures.exists(key)) this.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
    this.residents = new Residents(this, characters, this.walkGrid);
    this.game.events.emit(RESIDENTS_READY);
  }

  /**
   * Building names. Over the placeholder they are always shown; over a painted
   * map they would cover the art, so they appear on hover, or all at once with L.
   */
  private addLabels(): void {
    for (const building of BUILDINGS) {
      const style = { fontFamily: "ui-monospace, Menlo, monospace", backgroundColor: "rgba(16, 14, 34, 0.82)", padding: { x: 7, y: 2 } };
      const name = this.add
        .text(building.x, building.y - building.h - 34, building.name, { ...style, fontSize: "15px", fontStyle: "bold", color: "#fff6dc" })
        .setOrigin(0.5, 1)
        .setResolution(3)
        .setDepth(40);
      const purpose = this.add
        .text(building.x, building.y - building.h - 34, building.purpose, { ...style, fontSize: "12px", color: "#e3c27a" })
        .setOrigin(0.5, 0)
        .setResolution(3)
        .setDepth(40);
      this.labels.set(building.id, [name, purpose]);
    }
    this.allLabels = MAP_IMAGE === null;
    this.showLabels();
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      const at = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const over = BUILDINGS.find(
        (b) => Math.abs(at.x - b.x) <= b.w / 2 + 10 && at.y <= b.y + 15 && at.y >= b.y - b.h - 40,
      );
      const id = over?.id ?? null;
      if (id === this.hovered) return;
      this.hovered = id;
      this.showLabels();
    });
    this.input.keyboard?.on("keydown-L", () => {
      this.allLabels = !this.allLabels;
      this.showLabels();
    });
  }

  /** Labels keep their size on screen at any zoom, and stay inside the top of the map. */
  private sizeLabels(): void {
    const camera = this.cameras.main;
    const scale = 1 / camera.zoom;
    const top = camera.worldView.y;
    if (scale === this.labelScale && top === this.labelTop) return;
    this.labelScale = scale;
    this.labelTop = top;
    for (const building of BUILDINGS) {
      const [name, purpose] = this.labels.get(building.id)!;
      // Never above the top of the view, unless the building itself has scrolled out of it.
      const y = Math.min(Math.max(building.y - building.h - 34, top + (name!.height + 6) * scale), building.y - 60);
      name!.setScale(scale).setY(y);
      purpose!.setScale(scale).setY(y);
    }
  }

  private showLabels(): void {
    for (const [id, texts] of this.labels) {
      for (const text of texts) text.setVisible(this.allLabels || id === this.hovered);
    }
  }

  // --- Camera ---------------------------------------------------------------

  private setUpCamera(): void {
    const camera = this.cameras.main;
    camera.setBounds(0, 0, WORLD.width, WORLD.height);
    this.fitToScreen(true);
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.fitToScreen(false));

    // A press and release without moving is a click on a resident (or on nothing).
    this.input.on(Phaser.Input.Events.POINTER_UP, (pointer: Phaser.Input.Pointer) => {
      if (Math.hypot(pointer.upX - pointer.downX, pointer.upY - pointer.downY) > 5) return;
      const at = camera.getWorldPoint(pointer.upX, pointer.upY);
      this.onPick?.(this.residents?.pick(at.x, at.y) ?? null);
    });

    // Drag to pan. Taking the camera by hand stops it following anyone.
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      if (!pointer.isDown) return;
      if (Math.hypot(pointer.x - pointer.downX, pointer.y - pointer.downY) > 5) this.following = null;
      camera.scrollX -= (pointer.x - pointer.prevPosition.x) / camera.zoom;
      camera.scrollY -= (pointer.y - pointer.prevPosition.y) / camera.zoom;
    });

    // Scroll to zoom, keeping the point under the cursor in place.
    this.input.on(
      Phaser.Input.Events.POINTER_WHEEL,
      (pointer: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
        this.zoomAt(pointer.x, pointer.y, camera.zoom * (dy > 0 ? 0.88 : 1.14));
      },
    );

    const keyboard = this.input.keyboard;
    if (keyboard) {
      this.keys = keyboard.addKeys({
        up: Phaser.Input.Keyboard.KeyCodes.UP,
        down: Phaser.Input.Keyboard.KeyCodes.DOWN,
        left: Phaser.Input.Keyboard.KeyCodes.LEFT,
        right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        w: Phaser.Input.Keyboard.KeyCodes.W,
        a: Phaser.Input.Keyboard.KeyCodes.A,
        s: Phaser.Input.Keyboard.KeyCodes.S,
        d: Phaser.Input.Keyboard.KeyCodes.D,
      }) as NonNullable<typeof this.keys>;
      keyboard.on("keydown-G", () => this.toggleWalkGrid());
      keyboard.on("keydown-ZERO", () => this.fitToScreen(true));
      keyboard.on("keydown-PLUS", () => this.zoomAt(camera.width / 2, camera.height / 2, camera.zoom * 1.2));
      keyboard.on("keydown-MINUS", () => this.zoomAt(camera.width / 2, camera.height / 2, camera.zoom / 1.2));
    }
  }

  /** The smallest zoom still fills the window, so nothing outside the map is ever shown. */
  private fitToScreen(reset: boolean): void {
    const camera = this.cameras.main;
    this.minZoom = Math.max(camera.width / WORLD.width, camera.height / WORLD.height);
    if (reset || camera.zoom < this.minZoom) camera.setZoom(this.minZoom);
    if (reset) camera.centerOn(WORLD.width / 2, WORLD.height / 2);
  }

  private zoomAt(screenX: number, screenY: number, zoom: number): void {
    const camera = this.cameras.main;
    const next = Phaser.Math.Clamp(zoom, this.minZoom, MAX_ZOOM);
    // The camera zooms about its centre; solve for the scroll that keeps this world point fixed.
    const worldX = camera.scrollX + camera.width / 2 + (screenX - camera.width / 2) / camera.zoom;
    const worldY = camera.scrollY + camera.height / 2 + (screenY - camera.height / 2) / camera.zoom;
    camera.setZoom(next);
    camera.scrollX = worldX - camera.width / 2 - (screenX - camera.width / 2) / next;
    camera.scrollY = worldY - camera.height / 2 - (screenY - camera.height / 2) / next;
  }

  /** Green where agents can walk, with a marker at each door. For checking the layout. */
  private toggleWalkGrid(): void {
    if (this.gridOverlay) {
      this.gridOverlay.destroy();
      this.gridOverlay = undefined;
      return;
    }
    const { cols, rows, cell, cells } = this.walkGrid;
    const g = this.add.graphics().setDepth(50);
    g.fillStyle(0xc0392b, 0.28).fillRect(0, 0, WORLD.width, WORLD.height);
    g.fillStyle(0x2ecc71, 0.5);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (cells[row * cols + col] === 1) g.fillRect(col * cell, row * cell, cell - 1, cell - 1);
      }
    }
    g.fillStyle(0xffffff, 1).lineStyle(2, 0x14121f, 1);
    for (const building of BUILDINGS) {
      const door = doorOf(building);
      g.fillCircle(door.x, door.y, 6).strokeCircle(door.x, door.y, 6);
    }
    this.gridOverlay = g;
  }

  /** Where the camera is looking and how far in, for the sound of nearby places. */
  view(): { x: number; y: number; zoom: number; minZoom: number } {
    const camera = this.cameras.main;
    return { x: camera.midPoint.x, y: camera.midPoint.y, zoom: camera.zoom, minZoom: this.minZoom };
  }

  /** Follow a villager from close enough that, on a screen nobody touches, you can see what it is doing. */
  closeUp(id: string): void {
    this.following = id;
    const camera = this.cameras.main;
    this.tweens.add({ targets: camera, zoom: Math.min(this.minZoom * 2.4, MAX_ZOOM), duration: 1200, ease: "Sine.easeInOut" });
  }

  /** Stop following anyone and show the whole village, as the 0 key does. */
  overview(): void {
    this.following = null;
    this.fitToScreen(true);
  }

  /** Ease the camera over to a resident and keep it in view as it walks; null lets go. */
  follow(id: string | null): void {
    this.following = id;
    // Fully zoomed out the camera cannot move, so step in far enough to centre on them.
    const camera = this.cameras.main;
    const enough = this.minZoom * 1.45;
    if (id && camera.zoom < enough) this.tweens.add({ targets: camera, zoom: enough, duration: 450, ease: "Sine.easeOut" });
  }

  update(_time: number, delta: number): void {
    this.residents?.update(delta);
    this.sizeLabels();
    const camera = this.cameras.main;
    const target = this.following ? this.residents?.positionOf(this.following) : null;
    if (target) {
      const ease = 1 - Math.exp(-delta / 180);
      camera.scrollX += (target.x - camera.width / 2 - camera.scrollX) * ease;
      // Aim a little below them, so they stand clear of the dialogue box at the bottom.
      camera.scrollY += (target.y + 40 / camera.zoom - camera.height / 2 - camera.scrollY) * ease;
    }
    if (!this.keys) return;
    const step = (KEY_PAN_SPEED * delta) / 1000 / camera.zoom;
    if (this.keys.left.isDown || this.keys.right.isDown || this.keys.up.isDown || this.keys.down.isDown) this.following = null;
    if (this.keys.a.isDown || this.keys.d.isDown || this.keys.w.isDown || this.keys.s.isDown) this.following = null;
    if (this.keys.left.isDown || this.keys.a.isDown) camera.scrollX -= step;
    if (this.keys.right.isDown || this.keys.d.isDown) camera.scrollX += step;
    if (this.keys.up.isDown || this.keys.w.isDown) camera.scrollY -= step;
    if (this.keys.down.isDown || this.keys.s.isDown) camera.scrollY += step;
  }
}
