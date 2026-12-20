import type { Project } from '../db/queries/planner/types';
import { projectColor } from './projectTree';
import {
  Airplane, Atom, Bank, Barbell, Bed, BookOpen, Brain, Briefcase, Buildings, Camera, Car, ChartLineUp, Code, Coffee, Compass,
  Flag, Flask, Folder, ForkKnife, GameController, Globe, GraduationCap, Heart, House, Leaf, Lightbulb, MusicNotes, Newspaper,
  PaintBrush, PenNib, Plant, Rocket, ShoppingCart, Star, Target, Terminal, Trophy, Users, Wallet, Wrench,
  type Icon, type IconProps,
} from '@phosphor-icons/react';

/** The icons a project can be given, by the name stored in the database. Order is the picker's order. */
export const PLANNER_ICONS: Readonly<Record<string, Icon>> = {
  Briefcase, GraduationCap, Flask, Atom, Brain, BookOpen, Code, Terminal, Lightbulb, Rocket,
  Target, Flag, Trophy, Star, Compass, Globe, ChartLineUp, Bank, Wallet, ShoppingCart,
  Heart, Barbell, Leaf, Plant, ForkKnife, Coffee, Bed, House, Buildings, Car,
  Airplane, Camera, MusicNotes, PaintBrush, PenNib, Newspaper, GameController, Users, Wrench, Folder,
};

export const ICON_NAMES: readonly string[] = Object.keys(PLANNER_ICONS);

/** The icon named `icon`, or `fallback` when none is chosen (or the name is no longer known). */
export function EntityIcon({ icon, fallback, ...props }: { icon: string; fallback: Icon } & IconProps) {
  const Component = PLANNER_ICONS[icon] ?? fallback;
  return <Component {...props} />;
}

/** The default icon: a compass for a top-level project (an area of life), a folder for one nested inside another. */
export const defaultProjectIcon = (project: Pick<Project, 'parentId'>): Icon => (project.parentId ? Folder : Compass);

/** A project's icon in its color, inherited from its ancestors when it has none of its own. */
export function ProjectIcon({ project, projects, ...props }: { project: Project; projects: readonly Project[] } & IconProps) {
  return <EntityIcon icon={project.icon} fallback={defaultProjectIcon(project)} weight="bold" color={projectColor(projects, project.id)} {...props} />;
}
