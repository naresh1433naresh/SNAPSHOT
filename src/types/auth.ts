export type UserRole = 'CITIZEN' | 'CONTRACTOR';

export type SpotCategory = 'ROAD' | 'WATER' | 'LIGHTING' | 'SANITATION' | 'OTHER';
export type SpotStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

export interface UserPublic {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  company_or_party: string | null;
  license_or_govt_id: string | null;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token?: string | null;
  token_type?: string;
  role: UserRole;
  user_id: string;
  user?: UserPublic;
}

export type LoginResponse = AuthResponse;

export interface Spot {
  id: string;
  title: string;
  street_title: string;
  description: string;
  category: SpotCategory;
  status: SpotStatus;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  gps_accuracy?: number | null;
  captured_at?: string | null;
  photo_uri: string | null;
  before_photo_url: string | null;
  after_photo_url?: string | null;
  image_width?: number | null;
  image_height?: number | null;
  image_mime_type?: string | null;
  image_size_bytes?: number | null;
  image_exif_json?: string | null;
  official_name: string;
  contractor_name: string;
  upvotes_count: number;
  verifications_count: number;
  has_upvoted: boolean;
  user_verified?: boolean;
  reporter_id: string;
  reporter_name: string;
  assigned_contractor_id: string | null;
  assigned_contractor_name: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface SpotUpdateItem {
  id: string;
  spot_id: string;
  author_id: string;
  author_name: string;
  status_from: string | null;
  status_to: string | null;
  note: string;
  proof_photo_uri: string | null;
  created_at: string;
}

export interface CreateSpotInput {
  title: string;
  description: string;
  category: SpotCategory;
  address?: string;
  latitude?: number;
  longitude?: number;
  gps_accuracy?: number;
  captured_at?: string;
  official_name?: string;
  photo_uri?: string;
  photo_base64?: string;
  image_width?: number;
  image_height?: number;
  image_mime_type?: string;
  image_size_bytes?: number;
  image_exif_json?: string;
}
