export interface Client {
  id: string;
  name: string;
  created: string;
  updated: string;
}

export interface Project {
  id: string;
  name: string;
  client: string;
  created: string;
  updated: string;
}

export interface Asset {
  id: string;
  name: string;
  project: string;
  created: string;
  updated: string;
}

export type MediaType = "video" | "image" | "svg" | "audio" | "model";

export interface ImagePoint {
  x: number;
  y: number;
}

export type ModelSurfacePoint = [number, number, number];

export interface ModelViewpoint {
  position: [number, number, number];
  target: [number, number, number];
  orientation: [number, number, number, number];
  surfacePoint?: ModelSurfacePoint;
}

export interface AssetRevision extends Revision {
  asset: string;
  versionNumber: number;
  thumbnail?: string;
  video_file?: string;
  created: string;
  updated: string;
}

export interface DropdownOption {
  value: string;
  label: string;
}

export interface Comment {
  id: string;
  name: string;
  timestamp: string;
  text: string;
  revisionId: string;
  annotationId?: string;
  imagePosition?: ImagePoint | null;
  modelViewpoint?: ModelViewpoint | null;
  parentId?: string;
  mentions?: string[];
  created: string;
}

export interface Revision {
  id: string;
  sharedMediaUrl?: string;
  versionNumber?: number;
  title: string;
  description: string;
  video?: string;
  mediaType?: MediaType;
}

export interface LoaderData {
  revision: Revision;
  comments: Comment[];
  revisionId: string;
}

export interface Annotation {
  id: string;
  revisionId: string;
  timestamp: number;
  duration?: number;
  canvasData: any;
  createdBy?: string;
  authorId?: string;
  editVersion?: number;
  mutationId?: string;
  deleted?: boolean;
  created?: string;
  updated?: string;
}

export interface AssetCardProps {
  onOpen?: () => void;
  onClose?: () => void;
  initiallyOpen?: boolean;
  revision: AssetRevision;
  /** Breadcrumb shown in the review header, e.g. [client, project, asset]. */
  context?: string[];
}

export interface Task {
  id: string;
  commentId: string;
  revisionId: string;
  assignedTo: string;
  assignedBy: string;
  status: "open" | "in_progress" | "done";
  description: string;
  created: string;
  updated: string;
}

export interface PBUser {
  id: string;
  email: string;
  name?: string;
  avatar?: string;
}

export interface ShareLink {
  id: string;
  token: string;
  revisionId: string;
  expires: number;
  recipientEmail?: string;
  revoked?: boolean;
  createdBy?: string;
  created: string;
  updated: string;
}

export interface Notification {
  id: string;
  userId: string;
  type: "comment_added" | "annotation_added" | "revision_uploaded" | "mention" | "task_assigned";
  message: string;
  revisionId: string;
  sourceUser: string;
  read: boolean;
  created: string;
}
