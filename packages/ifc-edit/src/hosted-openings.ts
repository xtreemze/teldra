import {
  IFCAXIS2PLACEMENT2D, IFCAXIS2PLACEMENT3D, IFCBUILDINGSTOREY, IFCCARTESIANPOINT, IFCDIRECTION,
  IFCDOOR, IFCEXTRUDEDAREASOLID, IFCLOCALPLACEMENT, IFCOPENINGELEMENT, IFCPRODUCTDEFINITIONSHAPE,
  IFCRECTANGLEPROFILEDEF, IFCRELASSOCIATESMATERIAL, IFCRELCONTAINEDINSPATIALSTRUCTURE,
  IFCRELDEFINESBYPROPERTIES, IFCRELDEFINESBYTYPE, IFCRELFILLSELEMENT, IFCRELVOIDSELEMENT,
  IFCSHAPEREPRESENTATION, IFCWINDOW,
} from "web-ifc";
import type { Line } from "./ifc-session.js";
import { WallEditError } from "./wall-errors.js";
import type { WallGeometry, WallGraph } from "./wall.js";

/** Aperture dimensions in the host wall frame, in metres. */
export interface HostedWallOpening {
  readonly openingGlobalId: string;
  readonly fillingGlobalId: string;
  readonly fillingKind: "door" | "window";
  readonly startOffset: number;
  readonly endOffset: number;
  readonly sill: number;
  readonly head: number;
}

const EPS = 1e-8;
const CLEARANCE = 0.01;
const GUID = /^[0-3][0-9A-Za-z_$]{21}$/;
const ref = (value: { type?: number; value?: number } | null | undefined) => value?.type === 5 ? value.value : undefined;
const optional = (g: WallGraph, value: Line[string], type: number): Line | undefined => {
  const id = ref(value);
  return id === undefined || g.type(id) !== type ? undefined : g.line(id);
};
const numbers = (values: { value: number }[] | undefined, count: number): number[] | undefined => {
  const result = values?.map(v => v.value);
  return result?.length === count && result.every(Number.isFinite) ? result : undefined;
};

function aligned(g: WallGraph, value: Line[string], expected: readonly number[]): boolean {
  if (value == null) return true;
  const direction = numbers(optional(g, value, IFCDIRECTION)?.DirectionRatios, expected.length);
  if (!direction) return false;
  const scale = Math.hypot(...direction);
  return scale > EPS && direction.every((n, i) => Math.abs(n / scale - expected[i]!) <= EPS);
}

function origin(g: WallGraph, axis: Line | undefined, dimensions: 2 | 3): number[] | undefined {
  if (!axis || !aligned(g, axis.RefDirection, dimensions === 3 ? [1, 0, 0] : [1, 0]) || !aligned(g, axis.Axis, [0, 0, 1]))
    return undefined;
  return numbers(optional(g, axis.Location, IFCCARTESIANPOINT)?.Coordinates, dimensions);
}

function localOffset(g: WallGraph, placement: Line | undefined, parentId: number) {
  return placement && ref(placement.PlacementRelTo) === parentId
    ? origin(g, optional(g, placement.RelativePlacement, IFCAXIS2PLACEMENT3D), 3) : undefined;
}

interface Box { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
/** One wall-aligned rectangular Body extrusion, in the element's local frame. */
function rectangularBody(g: WallGraph, element: Line, offset: readonly number[]): Box | undefined {
  const shape = optional(g, element.Representation, IFCPRODUCTDEFINITIONSHAPE);
  if (shape?.Representations?.length !== 1) return undefined;
  const rep = optional(g, shape.Representations[0], IFCSHAPEREPRESENTATION);
  if (rep?.RepresentationIdentifier?.value !== "Body" || rep.RepresentationType?.value !== "SweptSolid" || rep.Items?.length !== 1)
    return undefined;
  const solid = optional(g, rep.Items[0], IFCEXTRUDEDAREASOLID);
  const profile = optional(g, solid?.SweptArea, IFCRECTANGLEPROFILEDEF);
  const direction = solid?.ExtrudedDirection;
  if (!solid || !profile || profile.ProfileType?.value !== "AREA" || !direction || !aligned(g, direction, [0, 0, 1]))
    return undefined;
  const pos = solid.Position == null ? [0, 0, 0] : origin(g, optional(g, solid.Position, IFCAXIS2PLACEMENT3D), 3);
  const centre = profile.Position == null ? [0, 0] : origin(g, optional(g, profile.Position, IFCAXIS2PLACEMENT2D), 2);
  const width = profile.XDim?.value, depth = profile.YDim?.value, height = solid.Depth?.value;
  if (!pos || !centre || ![width, depth, height].every(n => Number.isFinite(n) && n > EPS)) return undefined;
  const x = offset[0]! + pos[0]! + centre[0]!, y = offset[1]! + pos[1]! + centre[1]!, z = offset[2]! + pos[2]!;
  return { minX: x - width / 2, maxX: x + width / 2, minY: y - depth / 2, maxY: y + depth / 2, minZ: z, maxZ: z + height };
}

function storey(g: WallGraph, id: number): number | undefined {
  const containers = g.referrers(id).filter(r => g.type(r) === IFCRELCONTAINEDINSPATIALSTRUCTURE);
  if (containers.length !== 1) return undefined;
  return optional(g, g.line(containers[0]!).RelatingStructure, IFCBUILDINGSTOREY)?.expressID;
}

const staticFillingRelations = new Set([IFCRELDEFINESBYPROPERTIES, IFCRELDEFINESBYTYPE, IFCRELASSOCIATESMATERIAL, IFCRELCONTAINEDINSPATIALSTRUCTURE]);

/** Validate the existing void/fill graph without rewriting it. Only these child placements may follow the wall. */
export function inspectHostedOpenings(g: WallGraph, wall: Line, wallPlacementId: number, before: WallGeometry, after: WallGeometry) {
  const wallGuid = wall.GlobalId?.value;
  const hosted = (detail: string): never => { throw new WallEditError("hosted-opening", `Wall ${wallGuid} hosts an opening. ${detail}`); };
  const clearance = (detail: string): never => { throw new WallEditError("opening-clearance", `Wall ${wallGuid}: ${detail}`); };
  const voids = g.referrers(wall.expressID).filter(r => g.type(r) === IFCRELVOIDSELEMENT);
  if (!voids.length) return [];

  const hostStorey = storey(g, wall.expressID);
  if (hostStorey === undefined) hosted("The host must belong to one IFC storey.");
  if (Math.abs(before.thickness - after.thickness) > EPS || Math.abs(before.elevation - after.elevation) > EPS)
    throw new WallEditError("hosted-wall-dimension", "Keep this hosted wall’s thickness and elevation. The cut is fitted to the current wall depth and storey.");

  const usedIds = new Set<string>([wallGuid]);
  const result = voids.map(voidId => {
    const relation = g.line(voidId);
    const opening = optional(g, relation.RelatedOpeningElement, IFCOPENINGELEMENT);
    if (!opening || ref(relation.RelatingBuildingElement) !== wall.expressID || opening.PredefinedType?.value !== "OPENING")
      return hosted("Use a rectangular through-opening with an IFC door or window filling.");
    const openingRefs = g.referrers(opening.expressID);
    const fills = openingRefs.filter(r => g.type(r) === IFCRELFILLSELEMENT);
    if (fills.length !== 1 || openingRefs.some(r => r !== voidId && r !== fills[0] && g.type(r) !== IFCRELDEFINESBYPROPERTIES))
      return hosted("The opening must have one host, one filling and no dependent IFC geometry.");
    const fillId = fills[0]!;
    const fillRel = g.line(fillId);
    const fillingId = ref(fillRel.RelatedBuildingElement);
    const fillingType = fillingId === undefined ? undefined : g.type(fillingId);
    if (fillingId === undefined || ref(fillRel.RelatingOpeningElement) !== opening.expressID || (fillingType !== IFCDOOR && fillingType !== IFCWINDOW))
      return hosted("The opening must have one typed IFC door or window filling.");
    const filling = g.line(fillingId);
    if (storey(g, fillingId) !== hostStorey || g.referrers(fillingId).some(r => r !== fillId && !staticFillingRelations.has(g.type(r))))
      return hosted("The filling must be on the host’s storey and have no other placement-dependent IFC relationships.");

    const openingGlobalId = opening.GlobalId?.value, fillingGlobalId = filling.GlobalId?.value;
    for (const id of [openingGlobalId, fillingGlobalId]) {
      if (!GUID.test(id) || usedIds.has(id)) hosted("The openings and fillings must have distinct IFC GlobalIds.");
      usedIds.add(id);
    }
    const openingPlacement = optional(g, opening.ObjectPlacement, IFCLOCALPLACEMENT);
    const fillingPlacement = optional(g, filling.ObjectPlacement, IFCLOCALPLACEMENT);
    const openOffset = localOffset(g, openingPlacement, wallPlacementId);
    const fillOffset = openingPlacement && localOffset(g, fillingPlacement, openingPlacement.expressID);
    if (!openingPlacement || !fillingPlacement || !openOffset || !fillOffset)
      return hosted("The opening and filling need wall-aligned local placements chained to the wall and opening.");
    if (g.referrers(openingPlacement.expressID).some(r => r !== opening.expressID && r !== fillingPlacement.expressID) ||
        g.referrers(fillingPlacement.expressID).some(r => r !== fillingId))
      return hosted("The opening or filling placement is shared with another IFC element.");

    const cut = rectangularBody(g, opening, openOffset);
    const solid = rectangularBody(g, filling, openOffset.map((n, i) => n + fillOffset[i]!));
    if (!cut || !solid) return hosted("Use a single wall-aligned rectangular IFC extrusion for both the opening and filling.");
    if (solid.minX < cut.minX - EPS || solid.maxX > cut.maxX + EPS ||
        solid.minZ < cut.minZ - EPS || solid.maxZ > cut.maxZ + EPS ||
        solid.maxY <= EPS || solid.minY >= before.thickness - EPS)
      return clearance(`Filling ${fillingGlobalId} must fit inside the aperture and intersect the wall depth.`);
    const door = fillingType === IFCDOOR;
    for (const geometry of [before, after]) {
      const length = Math.hypot(geometry.end[0] - geometry.start[0], geometry.end[1] - geometry.start[1]);
      if (cut.minY >= -EPS || cut.maxY <= geometry.thickness + EPS ||
          cut.minX < CLEARANCE - EPS || cut.maxX > length - CLEARANCE + EPS ||
          cut.maxZ > geometry.height - CLEARANCE + EPS ||
          (door ? Math.abs(cut.minZ) > EPS : cut.minZ < CLEARANCE - EPS))
        return clearance(`Opening ${openingGlobalId} needs a through-cut, 10 mm of wall at ends and head, and ${door ? "a door at the wall base" : "10 mm beneath the window"}.`);
    }
    const preview: HostedWallOpening = {
      openingGlobalId, fillingGlobalId, fillingKind: door ? "door" : "window", startOffset: cut.minX, endOffset: cut.maxX, sill: cut.minZ, head: cut.maxZ,
    };
    return { placementId: openingPlacement.expressID, preview };
  });

  for (const [i, { preview: a }] of result.entries()) {
    for (const { preview: b } of result.slice(i + 1)) {
      const horizontalGap = Math.max(a.startOffset - b.endOffset, b.startOffset - a.endOffset);
      const verticalGap = Math.max(a.sill - b.head, b.sill - a.head);
      if (Math.max(horizontalGap, verticalGap) < CLEARANCE - EPS)
        clearance(`Openings ${a.openingGlobalId} and ${b.openingGlobalId} need 10 mm of wall between them.`);
    }
  }
  return result;
}
