import { request } from "@utils";

const API_PATH = "/wxmp/content";

const ContentAPI = {
  listContent(query?: ContentPageQuery) {
    return request<ApiResponse<PageResult<ContentTable>>>({
      url: `${API_PATH}/list`,
      method: "get",
      params: query,
    });
  },

  detailContent(query: number) {
    return request<ApiResponse<ContentTable>>({
      url: `${API_PATH}/detail/${query}`,
      method: "get",
    });
  },

  createContent(body: ContentForm) {
    return request<ApiResponse>({
      url: `${API_PATH}/create`,
      method: "post",
      data: body,
    });
  },

  generateContent(body: ContentGenerateForm) {
    return request<ApiResponse<ContentTable>>({
      url: `${API_PATH}/generate`,
      method: "post",
      data: body,
    });
  },

  updateContent(id: number, body: ContentForm) {
    return request<ApiResponse>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data: body,
    });
  },

  syncContent(id: number) {
    return request<ApiResponse<ContentTable>>({
      url: `${API_PATH}/sync/${id}`,
      method: "post",
    });
  },

  deleteContent(body: number[]) {
    return request<ApiResponse>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: body,
    });
  },
};

export default ContentAPI;

export interface ContentPageQuery extends PageQuery {
  title?: string;
  type?: number;
  status?: number;
}

export interface ContentTable extends BaseType {
  title?: string;
  type?: number;
  content?: string;
  html_content?: string;
  summary?: string;
  cover_url?: string;
  cover_media_id?: string;
  source_material_ids?: number[];
  status?: number;
  wechat_media_id?: string;
  sync_error?: string;
}

export interface ContentForm extends BaseFormType {
  title?: string;
  type?: number;
  content?: string;
  html_content?: string;
  summary?: string;
  cover_url?: string;
  cover_media_id?: string;
  source_material_ids?: number[];
  status?: number;
}

export interface ContentGenerateForm {
  material_ids: number[];
  topic: string;
  type: number;
  title_hint?: string;
}
