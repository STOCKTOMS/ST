import { classifyRequest } from '../core/workflow.js';
import { matchesAllTerms } from './textSearch.js';
import {
  STATUS_LABELS,
  RETURN_STATUS_LABELS,
  RETURN_STAGES,
  requestStageOf,
  returnNoOf,
} from './requestLabels.js';

// ตรรกะล้วนของหน้า "ประวัติใบเบิก/ใบคืนของ" (StockRequestPage): ความคืบหน้า นับตามขั้น กรอง ตัวเลือกสถานะ
// ย้ายมาจาก StockRequestPage.jsx โดยไม่เปลี่ยนตรรกะ เพื่อให้เทสต์ได้โดยไม่ต้องเรนเดอร์หน้า

// ความคืบหน้าของแต่ละใบเบิก (เบิก → อนุมัติ → จ่าย → คืน) คืนเป็น { [requestId]: flow }
// ใบเบิกที่มีใบคืนของค้างรอ (ไม่นับใบคืนเปล่า) จะถือว่าอยู่ขั้นรับคืน
export function buildRequestFlow(requests, returnHeaders) {
  const pendingReturn = new Set(
    returnHeaders
      .filter((h) => !h._blank && (h.status === 'pending' || h.status === 'pending_approval'))
      .map((h) => h.request_id)
  );
  return Object.fromEntries(
    requests.map((request) => [request.id, classifyRequest(request, pendingReturn.has(request.id))])
  );
}

// นับใบเบิกตามขั้นของปุ่มกรอง (ขั้น "รอตรวจรับคืน" นับรวมเป็น "จ่ายแล้ว")
export function countRequestStages(flowById) {
  const counts = {};
  Object.values(flowById).forEach((flow) => {
    const key = requestStageOf(flow.stage);
    counts[key] = (counts[key] || 0) + 1;
  });
  return counts;
}

export function filterRequests({ requests, flowById, search, statusFilter, stageFilter }) {
  return requests.filter((request) => {
    if (statusFilter !== 'all' && request.status !== statusFilter) return false;
    if (stageFilter !== 'all' && requestStageOf(flowById[request.id]?.stage) !== stageFilter) return false;

    return matchesAllTerms(
      [
        request.request_no,
        request.status,
        STATUS_LABELS[request.status],
        request.requester?.full_name,
        request.requester?.position,
        request.department?.name,
        request.job_name,
        request.job_no,
        request.customer_name,
        request.purpose,
      ],
      search
    );
  });
}

export function indexRequestsById(requests) {
  return Object.fromEntries(requests.map((row) => [row.id, row]));
}

// สถานะของใบเบิกที่มีอยู่จริงในข้อมูล เรียงตามลำดับใน STATUS_LABELS
export function requestStatusOptions(requests) {
  const found = new Set(requests.map((request) => request.status).filter(Boolean));
  return Object.keys(STATUS_LABELS).filter((status) => found.has(status));
}

export function countReturnStages(returnHeaders) {
  const counts = {};
  RETURN_STAGES.forEach((stage) => {
    counts[stage.key] = returnHeaders.filter((header) => stage.statuses.includes(header.status)).length;
  });
  return counts;
}

export function returnStatusOptions(returnHeaders) {
  const found = new Set(returnHeaders.map((header) => header.status).filter(Boolean));
  return Object.keys(RETURN_STATUS_LABELS).filter((status) => found.has(status));
}

export function filterReturns({ returnHeaders, requestById, search, returnStageFilter, returnStatusFilter }) {
  const stage = RETURN_STAGES.find((item) => item.key === returnStageFilter);

  return returnHeaders.filter((header) => {
    if (stage && !stage.statuses.includes(header.status)) return false;
    if (returnStatusFilter !== 'all' && header.status !== returnStatusFilter) return false;
    const request = requestById[header.request_id];
    return matchesAllTerms(
      [
        returnNoOf(header),
        header._blank ? 'ใบคืนของเปล่า' : request?.request_no,
        RETURN_STATUS_LABELS[header.status],
        header._blank ? header.requesterName : request?.requester?.full_name,
        header._blank ? header.departmentName : request?.department?.name,
        header.reason,
      ],
      search
    );
  });
}

// ผู้อนุมัติล้วน (ไม่ใช่ admin/คลัง) เห็นประวัติใบคืนของเฉพาะที่เกี่ยวข้องกับตัวเอง:
// ใบที่ตัวเองเป็นผู้ขอคืน/ผู้สร้าง/ผู้อนุมัติ หรือเป็นใบคืนของใบเบิกในแผนกของตัวเอง
// restrict=false → เห็นทั้งหมด; restrict=true แต่ไม่มี currentUserId → ไม่เห็นอะไรเลย
export function makeRelatedToMe({ restrict, currentUserId, myDepartmentId, departmentByRequest }) {
  return (header) => {
    if (!restrict) return true;
    if (!currentUserId) return false;
    if (
      header.requester_id === currentUserId ||
      header.created_by === currentUserId ||
      header.approval_by === currentUserId
    ) {
      return true;
    }
    const department = header._blank ? header.department_id : departmentByRequest.get(header.request_id);
    return Boolean(myDepartmentId) && department === myDepartmentId;
  };
}

// รวมใบคืนของเปล่าเข้ากับใบคืนปกติ เรียงใหม่สุดก่อน (ไม่แก้ลิสต์เดิม)
export function mergeBlankReturns(returnHeaders, blankRows) {
  return [...returnHeaders, ...blankRows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}
