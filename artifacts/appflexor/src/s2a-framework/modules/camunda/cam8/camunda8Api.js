import axios from "axios";
import { C8_API_URL } from "../../../Config";

// Camunda 8 uses string keys and nested response objects.  The UI still uses
// the legacy task shape, so this adapter is the only place where that shape
// is translated.
const servicePath = path =>
    path.startsWith("/v2/") ? path : `/v2${path}`;

const unwrap = response => {
    let value = response?.data ?? response;
    // /camunda8/service wraps the C8 response as:
    // { data: { page, items }, status: "SUCCESS" }.
    if (value?.status === "SUCCESS" && value.data) {
        value = value.data;
    }
    return value?.items || value?.data?.items ? value.data || value : value;
};

export const mapTask = task => ({
    ...task,
    id: task?.userTaskKey ?? task?.id,
    task_id: task?.userTaskKey ?? task?.id,
    task_name: task?.name ?? task?.task_name ?? "",
    name: task?.name ?? task?.task_name ?? "",
    process_name: task?.processName ?? task?.process_name ?? "",
    process_definition_key: task?.processDefinitionKey,
    process_definition_id: task?.processDefinitionId,
    // Camunda 7 UI configuration stores the BPMN process id in proc_def_key.
    // Keep the C8 deployment key separately for configurations that use it.
    process_def_key: task?.processDefinitionId ?? task?.processDefinitionKey ?? task?.process_def_key,
    proc_def_key: task?.processDefinitionId ?? task?.processDefinitionKey ?? task?.proc_def_key,
    process_instance_id: task?.processInstanceKey ?? task?.process_instance_id,
    instance_id: task?.processInstanceKey ?? task?.instance_id,
    // C8 may expose the application form reference instead of a Camunda
    // formKey. The existing task UI consumes the legacy form_key field.
    formKey:
        task?.formKey ??
        task?.externalFormReference ??
        task?.form_key ??
        "",
    form_key:
        task?.formKey ??
        task?.externalFormReference ??
        task?.form_key ??
        "",
    business_key: task?.businessId ?? task?.business_key ?? "",
    assignee: task?.assignee ?? "",
    created: task?.creationDate ?? task?.created,
    deadline: task?.dueDate ?? task?.deadline,
    candidate_group: task?.candidateGroups?.join(",") ?? task?.candidate_group ?? "",
    candidate_user: task?.candidateUsers?.join(",") ?? task?.candidate_user ?? "",
});

const serviceRequest = (method, path, data = {}) =>
    axios.post(C8_API_URL, {
        method,
        path: servicePath(path),
        data,
    });

const post = (path, data) => serviceRequest("POST", path, data);
const get = path => serviceRequest("GET", path);

export function normalizeProcessInstanceVariables(variables = {}, businessId = "") {
    const normalized = {};
    Object.entries(variables || {}).forEach(([name, rawValue]) => {
        if (rawValue && typeof rawValue === "object" && Object.prototype.hasOwnProperty.call(rawValue, "value")) {
            let value = rawValue.value;
            if (String(rawValue.type || "").toLowerCase() === "json" && typeof value === "string") {
                try { value = JSON.parse(value); } catch { /* preserve invalid JSON as text */ }
            }
            normalized[name] = value;
        } else {
            normalized[name] = rawValue;
        }
    });
    if (businessId) normalized.businessId = businessId;
    return normalized;
}

// Compatibility transport used by the copied Camunda 7 UI handlers. It keeps
// their state/event logic intact while translating their old task paths to C8.
export async function camunda8Request(request = {}) {
    if (request.dataKeys) {
        const taskRequest = request.dataKeys.find(item => item.key === "task");
        if (taskRequest?.request?.path) {
            const task = await getTask(taskRequest.request.path.split("/")[2]);
            return { status: 200, data: { task: { data: task } } };
        }
    }
    const sourcePath = request.path || "";
    const taskMatch = sourcePath.match(/^\/task\/([^/]+)(.*)$/);
    let path = sourcePath;
    let method = request.method || "GET";
    let data = request.data || {};
    if (taskMatch) {
        const [, taskKey, action] = taskMatch;
        path = `/user-tasks/${encodeURIComponent(taskKey)}`;
        if (action === "/complete") {
            path += "/completion";
            method = "POST";
            data = { variables: data.variables || {} };
        } else if (action === "/claim" || action === "/assignee") {
            path += "/assignment";
            method = "POST";
            data = { assignee: data.userId || data.assignee };
        } else if (action === "/unclaim") {
            path += "/assignee";
            method = "DELETE";
            data = undefined;
        } else if (action === "") {
            method = method === "PUT" ? "PATCH" : method;
            if (method === "PATCH") {
                const changeset = {};
                if (data?.due !== undefined) changeset.dueDate = data.due;
                if (data?.followUp !== undefined) changeset.followUpDate = data.followUp;
                if (data?.dueDate !== undefined) changeset.dueDate = data.dueDate;
                if (data?.followUpDate !== undefined) changeset.followUpDate = data.followUpDate;
                data = { changeset };
            }
        } else {
            path += "/effective-variables/search";
            method = "POST";
            data = { page: { limit: 1000 } };
        }
    }
    if (sourcePath.startsWith("/process-definition/key/") && sourcePath.endsWith("/start")) {
        const processDefinitionKey = sourcePath.split("/")[3];
        path = "/process-instances";
        method = "POST";
        data = {
            ...(/^\d+$/.test(processDefinitionKey)
                ? { processDefinitionKey }
                : { processDefinitionId: processDefinitionKey }),
            variables: normalizeProcessInstanceVariables(data.variables, data.businessKey),
        };
    }
    return serviceRequest(method, path, data).then(response => ({
        ...response,
        status: response.status >= 200 && response.status < 300 ? 200 : response.status,
    }));
}

export async function searchTasks({ assignee, limit = 100 } = {}) {

    const filter = { state: { $eq: "CREATED" } };
    if (assignee) filter.assignee = { $eq: assignee };
    const response = await post("/user-tasks/search", {
        page: { limit },
        sort: [{ field: "creationDate", order: "ASC" }],
        ...(Object.keys(filter).length ? { filter } : {}),
    });
    return (unwrap(response)?.items ?? [])
        .filter(task => !task?.state || task.state === "CREATED")
        .map(mapTask);
}

export async function searchProcessDefinitions({ limit = 100 } = {}) {
    const response = await post("/process-definitions/search", {
        page: { limit },
    });
    return (unwrap(response)?.items ?? []).map(process => ({
        ...process,
        id: process.processDefinitionId ?? process.processDefinitionKey,
        process_id: process.processDefinitionKey,
        process_key: process.processDefinitionId ?? process.processDefinitionKey,
        process_def_key: process.processDefinitionKey,
        process_name: process.name,
        name: process.name,
    }));
}

export async function searchProcessInstances({ processDefinitionKey, businessId, state } = {}) {
    const definitionFilter = processDefinitionKey
        ? (/^\d+$/.test(String(processDefinitionKey))
            ? { processDefinitionKey: String(processDefinitionKey) }
            : { processDefinitionId: String(processDefinitionKey) })
        : {};
    const response = await post("/process-instances/search", {
        filter: {
            ...definitionFilter,
            ...(businessId ? { businessId: String(businessId) } : {}),
            ...(state ? { state } : {}),
        },
        page: { limit: 1 },
    });
    return unwrap(response)?.items || [];
}

export async function camunda8InboxResponse({ assignee, limit = 100 } = {}) {
    return { data: { C_STATUS: "SUCCESS", C_DATA: { taskListOrder: await searchTasks({ assignee, limit }) } } };
}

export async function getTask(taskKey) {
    const task = unwrap(await get(`/user-tasks/${encodeURIComponent(taskKey)}`));
    const [variables, processInstance] = await Promise.all([
        post(
            `/user-tasks/${encodeURIComponent(taskKey)}/effective-variables/search`,
            { page: { limit: 1000 } },
        ).then(unwrap),
        task?.processInstanceKey
            ? get(`/process-instances/${encodeURIComponent(task.processInstanceKey)}`)
                .then(unwrap)
                .catch(() => null)
            : Promise.resolve(null),
    ]);
    const values = {};
    (variables?.items ?? []).forEach(variable => {
        let value = variable.value;
        if (typeof value === "string") {
            try { value = JSON.parse(value); } catch { /* keep plain text */ }
        }
        values[variable.name] = value;
    });
    const mappedTask = mapTask(task);
    return {
        ...mappedTask,
        business_key: mappedTask.business_key || values.businessId || values.business_key || "",
        process_start_date:
            processInstance?.startDate ||
            processInstance?.start_date ||
            processInstance?.creationDate ||
            "",
        variables: values,
    };
}

export const completeTask = (taskKey, variables = {}) =>
    post(`/user-tasks/${encodeURIComponent(taskKey)}/completion`, { variables });

export const assignTask = (taskKey, assignee) =>
    post(`/user-tasks/${encodeURIComponent(taskKey)}/assignment`, { assignee });

export const unassignTask = taskKey =>
    serviceRequest("DELETE", `/user-tasks/${encodeURIComponent(taskKey)}/assignee`);

export const updateTask = (taskKey, data) =>
    serviceRequest("PATCH", `/user-tasks/${encodeURIComponent(taskKey)}`, data);

export const startProcess = ({ processDefinitionKey, variables = {}, businessId }) =>
    post("/process-instances", {
        ...(/^\d+$/.test(String(processDefinitionKey))
            ? { processDefinitionKey }
            : { processDefinitionId: processDefinitionKey }),
        variables: normalizeProcessInstanceVariables(variables),
        businessId,
    });

