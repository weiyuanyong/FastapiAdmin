import { request } from "@utils";

const API_PATH = "/wxmp/wechat";

const WechatAPI = {
  precheck() {
    return request<ApiResponse<WechatPrecheckResult>>({
      url: `${API_PATH}/precheck`,
      method: "get",
    });
  },

  listDrafts(query?: { offset?: number; count?: number }) {
    return request<ApiResponse<WechatDraftList>>({
      url: `${API_PATH}/drafts`,
      method: "get",
      params: query,
    });
  },

  draftDetail(media_id: string) {
    return request<ApiResponse<WechatDraftDetail>>({
      url: `${API_PATH}/draft`,
      method: "get",
      params: { media_id },
    });
  },

  deleteDraft(media_id: string) {
    return request<ApiResponse>({
      url: `${API_PATH}/draft`,
      method: "delete",
      params: { media_id },
    });
  },

  updateDraft(body: { media_id: string; title: string; content: string; thumb_media_id?: string; digest?: string; author?: string }) {
    return request<ApiResponse>({
      url: `${API_PATH}/draft/update`,
      method: "post",
      data: body,
    });
  },
};

export default WechatAPI;

export interface WechatPrecheckResult {
  app_id_configured: boolean;
  secret_configured: boolean;
  token_ok: boolean;
  draft_available: boolean;
  message: string;
}

export interface WechatDraftItem {
  media_id: string;
  title: string;
  update_time: string | null;
}

export interface WechatDraftList {
  total_count: number;
  items: WechatDraftItem[];
}

export interface WechatDraftDetail {
  title: string;
  author: string;
  digest: string;
  content: string;
  thumb_url: string;
  thumb_media_id: string;
}
