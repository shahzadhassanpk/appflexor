import axios from "axios";
import { API_URL } from "../../../../Config";
import { camunda8Request, searchProcessDefinitions, searchProcessInstances } from "../camunda8Api";

function unwrapC8(response) {
    const envelope = response?.data ?? response ?? {};
    return envelope?.status === "SUCCESS" && envelope.data ? envelope.data : envelope;
}

async function c8Search(path, data) {
    const response = await camunda8Request({ path, method: "POST", data });
    const payload = unwrapC8(response);
    return payload?.items || payload?.data?.items || payload?.data || [];
}

function mapDefinition(definition = {}) {
    return {
        ...definition,
        id: definition.processDefinitionId || definition.id || definition.processDefinitionKey,
        key: definition.processDefinitionId || definition.key || definition.processDefinitionKey,
        name: definition.name || definition.processName || definition.processDefinitionId,
        version: definition.processDefinitionVersion || definition.version,
        processDefinitionKey: definition.processDefinitionKey,
    };
}

function mapInstance(instance = {}) {
    return {
        ...instance,
        id: instance.processInstanceKey || instance.id,
        processInstanceKey: instance.processInstanceKey || instance.id,
        definitionId: instance.processDefinitionId || instance.definitionId,
        processDefinitionId: instance.processDefinitionId || instance.definitionId,
        startTime: instance.startDate || instance.startTime,
    };
}

export async function fetchBpmData(dataKeys) {
    const result = {};
    await Promise.allSettled((dataKeys || []).map(async item => {
        let rows = [];
        if (String(item?.key || "").startsWith("variables_")) {
            const instanceKey = String(item.key).slice("variables_".length);
            const variables = await c8Search(
                "/variables/search",
                {
                    filter: { processInstanceKey: instanceKey },
                    page: { limit: 1000 },
                },
            );
            rows = Object.fromEntries(variables.map(variable => [
                variable.name,
                { value: variable.value, type: variable.type || "" },
            ]));
            result[item.key] = rows;
            return;
        }
        if (String(item?.key || "").startsWith("activity_")) {
            const activities = await c8Search("/element-instances/search", {
                filter: { processInstanceKey: String(item.key).slice("activity_".length) },
                page: { limit: 1000 },
            });
            result[item.key] = activities
                .filter(activity =>
                    String(activity?.state || "").toUpperCase() === "ACTIVE" ||
                    activity?.endDate === null,
                )
                .map(activity => ({
                    activityId: activity.elementId || activity.elementInstanceKey || activity.id,
                    activityName: activity.elementName || activity.elementId || "Unknown activity",
                    activityType: activity.elementType || "",
                    elementId: activity.elementId,
                    elementName: activity.elementName,
                    type: activity.type || activity.elementType || "",
                }));
            return;
        }
        switch (item?.key) {
        case "definitions":
            rows = (await searchProcessDefinitions({ limit: 1000 })).map(mapDefinition);
            break;
        case "activeInstances":
            rows = (await searchProcessInstances({ state: "ACTIVE" })).map(mapInstance);
            break;
        case "suspendedInstances":
            // C8 process instances do not have the C7 suspended state.
            rows = [];
            break;
        case "runningHistory":
            rows = (await searchProcessInstances({ state: "ACTIVE" })).map(instance => ({
                id: instance.processInstanceKey,
                processInstanceId: instance.processInstanceKey,
                processDefinitionId: instance.processDefinitionId,
                startTime: instance.startDate,
            }));
            break;
        case "failedJobs":
            rows = (await c8Search("/jobs/search", {
                filter: { state: "FAILED" },
                page: { limit: 1000 },
            })).map(job => ({
                ...job,
                id: job.jobKey || job.id,
                processInstanceId: job.processInstanceKey || job.processInstanceId,
                processDefinitionId: job.processDefinitionId,
                retries: job.retries,
                exceptionMessage: job.errorMessage || job.exceptionMessage,
            }));
            break;
        case "incidents":
            rows = (await c8Search("/incidents/search", {
                page: { limit: 1000 },
            })).map(incident => ({
                ...incident,
                id: incident.incidentKey || incident.id,
                processInstanceId: incident.processInstanceKey || incident.processInstanceId,
                processDefinitionId: incident.processDefinitionId,
                incidentMessage: incident.errorMessage || incident.incidentMessage,
                incidentType: incident.type || incident.incidentType,
            }));
            break;
        default:
            rows = [];
        }
        result[item.key] = rows;
    }));
    return result;
}

export async function fetchProcessDefinitionVersions(processKey) {
    const definitions = await searchProcessDefinitions({ limit: 1000 });
    return definitions
        .filter(definition =>
            String(definition.processDefinitionId || definition.processDefinitionKey) === String(processKey),
        )
        .map(mapDefinition);
}

export function readBpmData(payload, key, fallback = []) {
    const value = payload?.[key];
    if (Array.isArray(value)) return value;
    return value?.items ?? value?.data?.items ?? value?.data ?? value?.C_DATA ?? value ?? fallback;
}

export async function fetchTenantData(dataKeys) {
    const response = await axios.post(
        API_URL + "?service.key=masterKey.tenantData",
        { dataKeys },
    );
    if (response?.data?.C_STATUS !== "SUCCESS") {
        throw new Error(
            response?.data?.C_MESSAGE ||
            response?.data?.message ||
            "Unable to load dashboard data.",
        );
    }
    return response?.data?.C_DATA || {};
}

export async function fetchProcessCatalog() {
    const data = await fetchTenantData([
        {
            serviceParams: "",
            dataKey: "processes",
            serviceKey: "sys.process.all",
            mode: "formData",
        },
        {
            serviceParams: "",
            dataKey: "processMap",
            serviceKey: "process.map",
            mode: "formData",
        },
        {
            serviceParams: "",
            dataKey: "processBusinessAreas",
            serviceKey: "process.business.area",
            mode: "formData",
        },
        {
            serviceParams: "",
            dataKey: "processCategories",
            serviceKey: "process.category",
            mode: "formData",
        },
    ]);
    const processMapRows = Array.isArray(data?.processMap) ? data.processMap : [];
    const processRows = Array.isArray(data?.processes) ? data.processes : [];
    const mapByProcessKey = new Map(
        processMapRows
            .filter(item => item?.process_key)
            .map(item => [String(item.process_key), item]),
    );
    const rows = processRows.length
        ? processRows.map(item => ({
            ...(mapByProcessKey.get(String(item.process_key)) || {}),
            ...item,
        }))
        : processMapRows;
    const businessAreaMap = buildMasterDataLookupMap(data?.processBusinessAreas || []);
    const categoryMap = buildMasterDataLookupMap(data?.processCategories || []);
    const uniqueRows = [
        ...new Map(
            rows
                .filter(item => item?.process_key)
                .map(item => {
                    const processKey = String(item.process_key);
                    return [
                        processKey,
                        {
                            ...item,
                            business_area_label:
                                resolveMappedLabel(item?.business_area, businessAreaMap, "Uncategorized"),
                            category_label: resolveMappedLabel(item?.category, categoryMap, ""),
                        },
                    ];
                }),
        ).values(),
    ];
    uniqueRows.sort((left, right) =>
        String(left.title || left.process_key).localeCompare(
            String(right.title || right.process_key),
        ),
    );
    return uniqueRows;
}

function buildMasterDataLookupMap(rows) {
    return (Array.isArray(rows) ? rows : []).reduce((result, row) => {
        const lookupId = String(
            row?.id ||
            row?.key ||
            row?.value ||
            "",
        ).trim();

        const label = String(
            row?.label ||
            row?.title ||
            row?.name ||
            row?.business_area ||
            row?.businessArea ||
            row?.category ||
            row?.process_category ||
            row?.processCategory ||
            "",
        ).trim();

        if (lookupId && label) {
            result[lookupId] = label;
        }
        return result;
    }, {});
}

function resolveMappedLabel(value, lookupMap, fallback) {
    const lookupId = String(value || "").trim();
    if (!lookupId) {
        return fallback;
    }
    return lookupMap[lookupId] || lookupId || fallback;
}
