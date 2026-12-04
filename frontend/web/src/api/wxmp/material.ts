import { request } from "@utils";

const API_PATH = "/wxmp/material";

const MaterialAPI = {
  listMaterial(query?: MaterialPageQuery) {
    return request<ApiResponse<PageResult<MaterialTable>>>({
      url: `${API_PATH}/list`,
      method: "get",
      params: query,
    });
  },

  detailMaterial(query: number) {
    return request<ApiResponse<MaterialTable>>({
      url: `${API_PATH}/detail/${query}`,
      method: "get",
    });
  },

  createMaterial(body: MaterialForm) {
    return request<ApiResponse>({
      url: `${API_PATH}/create`,
      method: "post",
      data: body,
    });
  },

  updateMaterial(id: number, body: MaterialForm) {
    return request<ApiResponse>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data: body,
    });
  },

  deleteMaterial(body: number[]) {
    return request<ApiResponse>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: body,
    });
  },

  batchMaterial(body: BatchType) {
    return request<ApiResponse>({
      url: `${API_PATH}/status/batch`,
      method: "patch",
      data: body,
    });
  },
};

export default MaterialAPI;

export interface MaterialPageQuery extends PageQuery {
  name?: string;
  type?: number;
  status?: number;
}

export interface MaterialTable extends BaseType {
  name?: string;
  type?: number;
  content?: string;
  file_url?: string;
  file_name?: string;
  description?: string;
  status?: number;
}

export interface MaterialForm extends BaseFormType {
  name?: string;
  type?: number;
  content?: string;
  file_url?: string;
  file_name?: string;
  description?: string;
  status?: number;
}
