/**
 * lib/motion/nodes/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The node library. Adding a primitive is one definition module plus one entry
 * here; the registry, add menu, inspector, engine manifest and renderer lookup
 * all follow from that.
 */

import { cameraPerspective } from './camera';
import type { MotionNodeTypeDefinition } from './definition';
import { effectNodes } from './effects';
import { deviceNodes } from './geometry';
import { dataNodes } from './data';
import { graphicNodes } from './graphics';
import { lightAmbient, lightDirectional, lightPoint, lightSpot } from './lighting';
import { modelGltf } from './model';
import { proceduralNodes } from './procedural';
import { geometryPrimitives } from './primitives';
import { productNodes } from './product';
import { sceneGroup } from './scene';
import { shapeEllipse, shapeRect } from './shapes';
import {
  stageBackdrop,
  stageContactShadow,
  stageCyclorama,
  stageFog,
  stageGrid,
  stageGround,
  stageParticles,
  stagePedestal,
} from './stage';
import { screenImage, screenVideo } from './surfaces';
import { textBody, textCaption, textExtruded, textQuote, textTitle } from './text';
import { uiNodes } from './ui';
import { worldNodes } from './world';

export const MOTION_NODE_TYPES: readonly MotionNodeTypeDefinition[] = [
  sceneGroup,
  cameraPerspective,
  ...deviceNodes,
  ...geometryPrimitives,
  ...productNodes,
  ...graphicNodes,
  ...dataNodes,
  ...uiNodes,
  screenImage,
  screenVideo,
  textTitle,
  textBody,
  textCaption,
  textQuote,
  textExtruded,
  shapeRect,
  shapeEllipse,
  stageGround,
  stagePedestal,
  stageContactShadow,
  stageBackdrop,
  stageCyclorama,
  stageGrid,
  stageParticles,
  stageFog,
  modelGltf,
  ...proceduralNodes,
  lightAmbient,
  lightDirectional,
  lightPoint,
  lightSpot,
  ...worldNodes,
  ...effectNodes,
];

export type { MotionNodeTypeDefinition } from './definition';
