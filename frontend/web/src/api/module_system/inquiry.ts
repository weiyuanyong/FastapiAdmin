import { request } from "@utils";

export interface Inquiry {
  id: number;
  uuid: string;
  message: string;
  contact: string;
  source_path: string;
  status: "pending" | "following" | "closed";
  note: string;
  notification_status: string;
  notification_error: string;
  notification_attempts: number;
  created_time: string;
}
export interface InquiryPage {
  items: Inquiry[];
  total: number;
  mail_configured: boolean;
}
export interface InquiryMailConfig {
  enabled: boolean;
  host: string;
  port: number;
  security: "ssl" | "starttls";
  username: string;
  recipient: string;
  password_configured: boolean;
  configured: boolean;
}
export type InquiryMailInput = Omit<InquiryMailConfig, "password_configured" | "configured"> & {
  password: string;
  clear_password: boolean;
};
export const InquiryAPI = {
  mailConfig() {
    return request<ApiResponse<InquiryMailConfig>>({
      url: "/system/inquiry/mail-config",
      method: "get",
    });
  },
  saveMailConfig(data: InquiryMailInput) {
    return request<ApiResponse<InquiryMailConfig>>({
      url: "/system/inquiry/mail-config",
      method: "put",
      data,
    });
  },
  testMailConnection() {
    return request<ApiResponse<{ connected: boolean }>>({
      url: "/system/inquiry/mail-config/test",
      method: "post",
      timeout: 60000,
    });
  },
  list(params: { page_no: number; page_size: number; status?: string }) {
    return request<ApiResponse<InquiryPage>>({
      url: "/system/inquiry/list",
      method: "get",
      params,
    });
  },
  update(id: number, data: { status: Inquiry["status"]; note: string }) {
    return request<ApiResponse<Inquiry>>({ url: `/system/inquiry/${id}`, method: "put", data });
  },
  notify(id: number) {
    return request<ApiResponse>({ url: `/system/inquiry/${id}/notify`, method: "post" });
  },
};
