import axios from "axios";
import BpmnNavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import camundaModdle from "camunda-bpmn-moddle/resources/camunda.json";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import React, { useEffect, useRef, useState } from "react";
import { Modal } from "react-bootstrap";
import { API_URL, C8_API_URL, FILE_URL } from "../../../Config";
import { tryParseJSONObject } from "../../../utils/utils";
import { PropertyEditorModal } from "./PropertyEditorModal";

const DB_TABLE = "process";
const PROCESS_ENGINE_TYPE = "CAMUNDA_EIGHT";
const STATUS   = { none: "NONE", create: "CREATE", update: "UPDATE" };
const INITIAL_ITEM = { id: "", title: "", process_def_key: "", process_file: "", file_url: "" };
const APP_SERVICE_TOPIC = "app.service";
const LEGACY_APP_SERVICE_TOPICS = {
    "get.formData": "app.service.getData",
    "update.formData": "app.service.updateForData",
    "send.email": "app.service.sendEmail",
};
const APP_SERVICE_TOPIC_TO_KEY = Object.fromEntries(
    Object.entries(LEGACY_APP_SERVICE_TOPICS).map(([key, topic]) => [topic, key]),
);
const ELEM_TABS = [
    { key: "userTasks",    label: "User Tasks",     icon: "fa-user-check" },
    { key: "serviceTasks", label: "Service Tasks",  icon: "fa-gear" },
    { key: "variables",    label: "Variables",      icon: "fa-database" },
];

function getAppServiceTopic() {
    return APP_SERVICE_TOPIC;
}

function getAppServiceKeyFromTopic(topic) {
    return APP_SERVICE_TOPIC_TO_KEY[topic] || "";
}

function isAppServiceTopic(topic) {
    return topic === APP_SERVICE_TOPIC ||
        topic === "appflexor.app.service" ||
        topic === "app.service.api" ||
        Boolean(getAppServiceKeyFromTopic(topic));
}

function getAppServiceConfigRows(config = {}, service = "") {
    const rawRows = Array.isArray(config.dataKeys)
        ? config.dataKeys
        : Array.isArray(config.services)
            ? config.services
            : [];

    if (rawRows.length) {
        return rawRows.map(row => ({
            serviceKey: row.serviceKey || row.emailKey || row.formId || "",
            serviceParams: row.serviceParams || "",
            dataKey: row.dataKey || row.result || row.resultVariable || "",
            mode: row.mode || "formData",
        }));
    }

    const serviceKey = service === "send.email"
        ? (config.emailKey || config.serviceKey || "")
        : (config.serviceKey || config.formId || "");

    return [{
        serviceKey,
        serviceParams: config.serviceParams || "",
        dataKey: config.dataKey || config.result || config.resultVariable || "",
        mode: config.mode || "formData",
    }];
}

function getAppServiceConfig(config = {}, service = "") {
    return {
        dataKeys: getAppServiceConfigRows(config, service).map(row => ({
            serviceKey: row.serviceKey || "",
            serviceParams: row.serviceParams || "",
            dataKey: row.dataKey || "result",
            mode: row.mode || "formData",
        })),
    };
}

function getFirstAppServiceKey(config = {}, service = "") {
    return getAppServiceConfigRows(config, service).find(row => row.serviceKey?.trim())?.serviceKey || "";
}

function getAppServiceKeyCount(config = {}, service = "") {
    return getAppServiceConfigRows(config, service).filter(row => row.serviceKey?.trim()).length;
}

function hasAppServiceConfig(config = {}, service = "") {
    return Boolean(getFirstAppServiceKey(config, service));
}

/**
 * Self-contained Process Deployment dialog.
 *
 * Props:
 *   show              boolean — controls visibility
 *   initialItem       object  — record to edit; INITIAL_ITEM for new
 *   initialFormStatus string  — STATUS.create | STATUS.update
 *   onClose           ()=>void — called when dialog should close (parent sets show=false)
 *   onGetData         ()=>void — called after save / delete to refresh the list
 *   appContext         object  — app context (tenant subscription etc.)
 */
export function ProcessDeployDialogC8({
    show,
    initialItem,
    initialFormStatus,
    onClose,
    onGetData,
    appContext,
}) {
    /* ── Record + form state ──────────────────────────────────────────── */
    const [selectedItem,      setSelectedItem]      = useState(INITIAL_ITEM);
    const [formStatus,        setFormStatus]        = useState(STATUS.create);
    const [saveIsDisabled,    setSaveIsDisabled]    = useState(false);
    const [processes,         setProcesses]         = useState([]); // [{id,name}] from BPMN
    const [fileStatus,        setFileStatus]        = useState("");
    const [showDiscardModal,  setShowDiscardModal]  = useState(false);
    const [clearConfirmTask,  setClearConfirmTask]  = useState(null);

    /* ── Window / viewer layout ──────────────────────────────────────── */
    const [toggleModalWindow, setToggleModalWindow] = useState("maximize");
    const [toggleBpmnViewer,  setToggleBpmnViewer]  = useState("restore");

    /* ── Deploy ──────────────────────────────────────────────────────── */
    const [deployPending, setDeployPending] = useState(false);
    const [deploying,     setDeploying]     = useState(false);

    /* ── Inline status pill ──────────────────────────────────────────── */
    const [statusMsg,      setStatusMsg]      = useState(null);
    const statusTimeoutRef                    = useRef(null);
    function setStatus(text, type = "success") {
        if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
        setStatusMsg({ text, type });
        statusTimeoutRef.current = setTimeout(() => setStatusMsg(null), 4000);
    }

    /* ── Viewer state ────────────────────────────────────────────────── */
    const [xmlLoading,      setXmlLoading]      = useState(false);
    const [bpmnProcesses,   setBpmnProcesses]   = useState([]);
    const [activeProcessId, setActiveProcessId] = useState("");
    const [elementsMap,     setElementsMap]     = useState(
        { userTasks: [], serviceTasks: [], variables: [], startEvents: [] },
    );
    const [activeElemTab, setActiveElemTab] = useState("userTasks");
    const [xmlDirty,      setXmlDirty]      = useState(false);

    /* ── Property editor state ───────────────────────────────────────── */
    const [propModal,     setPropModal]     = useState(null);
    const [propForm,      setPropForm]      = useState({});
    const [propLoading,   setPropLoading]   = useState(false);
    const [groups,        setGroups]        = useState([]);
    const [users,         setUsers]         = useState([]);
    const [formList,      setFormList]      = useState([]);
    const [refDataLoaded, setRefDataLoaded] = useState(false);
    const [aiAgents,      setAiAgents]      = useState([]);
    const [aiAgentTasks,  setAiAgentTasks]  = useState([]);
    const [aiTasksLoading,setAiTasksLoading]= useState(false);

    /* ── Refs ────────────────────────────────────────────────────────── */
    const restoreViewerRef  = useRef(null);
    const maxViewerRef      = useRef(null);
    const viewerInstanceRef = useRef(null);
    const currentXmlRef     = useRef(null);
    const allElementsRef    = useRef([]);
    const pendingFileRef    = useRef(null);
    const zeebeTaskTypesRef = useRef({});
    const zeebeFormReferencesRef = useRef({});
    const camundaCandidateGroupsRef = useRef({});

    /* ── Computed ────────────────────────────────────────────────────── */
    const fileUrl =
        FILE_URL + "/" + DB_TABLE + "/" + selectedItem.id + "/" + selectedItem.process_file;

    /* ═══════════════════════════════════════════════════════════════════
       Initialise when the dialog opens
    ═══════════════════════════════════════════════════════════════════ */
    useEffect(() => {
        if (!show) return;
        const item = initialItem || INITIAL_ITEM;
        setSelectedItem(item);
        setFormStatus(initialFormStatus || STATUS.create);
        // setSaveIsDisabled(true);
        setXmlDirty(false);
        currentXmlRef.current  = null;
        allElementsRef.current = [];
        pendingFileRef.current = null;
        zeebeTaskTypesRef.current = {};
        zeebeFormReferencesRef.current = {};
        camundaCandidateGroupsRef.current = {};
        setBpmnProcesses([]);
        setActiveProcessId("");
        setElementsMap({ userTasks: [], serviceTasks: [], variables: [], startEvents: [] });
        setActiveElemTab("userTasks");
        const hasProcessFile = Boolean(item.process_file);
        const hasDeployment = Boolean(item.version || item.deployment || item.process_id);
        setDeployPending(hasProcessFile && !hasDeployment);
        setToggleBpmnViewer("restore");
        setFileStatus("");
        setStatusMsg(null);
        setClearConfirmTask(null);
        setProcesses(
            tryParseJSONObject(
                item.processes,
                item.title ? [{ name: item.title, id: item.process_def_key }] : [],
            ),
        );
        // Load reference data (groups, users, forms) eagerly so the user-task
        // table can resolve assignee/group names without waiting for the
        // property editor modal to be opened first.
        loadRefData();
    }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ── saveIsDisabled computed from selectedItem ─────────────────── */
    useEffect(() => {
        setSaveIsDisabled(
            !(selectedItem.title && selectedItem.process_def_key && selectedItem.process_file),
        );
    }, [selectedItem]);

    /* ── Fetch BPMN when dialog opens or fileUrl changes ───────────── */
    useEffect(() => {
        const requestedItemId = initialItem?.id || "";
        if (
            show &&
            selectedItem.id === requestedItemId &&
            selectedItem.process_file &&
            selectedItem.id
        ) {
            fetchAndLoadBpmn(fileUrl);
        }
    }, [show, fileUrl, initialItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ── Auto-load AI tasks when agents are populated ───────────────── */
    useEffect(() => {
        if (
            propModal?.type === "serviceTasks" &&
            propForm.serviceType === "ai" &&
            propForm.agentKey &&
            aiAgents.length > 0 &&
            !aiTasksLoading
        ) {
            // Reload when modal/agent changes or when current saved task isn't in the loaded list.
            const hasCurrentTask = !propForm.taskKey || aiAgentTasks.some(t => t.value === propForm.taskKey);
            if (aiAgentTasks.length === 0 || !hasCurrentTask) {
                loadAiTasksForAgent(propForm.agentKey);
            }
        }
    }, [propModal, propForm.serviceType, propForm.agentKey, propForm.taskKey, aiAgents, aiTasksLoading]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ═══════════════════════════════════════════════════════════════════
       Viewer lifecycle — recreate when dialog shows / viewer mode toggles
    ═══════════════════════════════════════════════════════════════════ */
    useEffect(() => {
        if (!show) {
            if (viewerInstanceRef.current) {
                viewerInstanceRef.current.destroy();
                viewerInstanceRef.current = null;
            }
            currentXmlRef.current = null;
            return;
        }
        const container =
            toggleBpmnViewer === "maximize" ? maxViewerRef.current : restoreViewerRef.current;
        if (!container) return;

        if (viewerInstanceRef.current) {
            viewerInstanceRef.current.destroy();
            viewerInstanceRef.current = null;
        }

        const viewer = new BpmnNavigatedViewer({
            container,
            moddleExtensions: { camunda: camundaModdle },
        });
        viewerInstanceRef.current = viewer;

        if (currentXmlRef.current) {
            viewer
                .importXML(currentXmlRef.current)
                .then(() => {
                    viewer.get("canvas").zoom("fit-viewport");
                    extractElements(viewer);
                })
                .catch(err => console.error("BPMN re-import error:", err));
        }
    }, [show, toggleBpmnViewer]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ═══════════════════════════════════════════════════════════════════
       BPMN helpers
    ═══════════════════════════════════════════════════════════════════ */
    function getProcessId(bo) {
        let cur = bo;
        while (cur) {
            if (cur.$type === "bpmn:Process") return cur.id;
            cur = cur.$parent;
        }
        return null;
    }

    function getZeebeTaskDefinition(bo = {}) {
        const values = bo.extensionElements?.values || [];
        return values.find(value =>
            value?.$type === "zeebe:TaskDefinition" ||
            value?.$type?.endsWith(":TaskDefinition") ||
            value?.$attrs?.["zeebe:type"] ||
            value?.$attrs?.type,
        );
    }

    function getZeebeTaskType(bo = {}) {
        const taskDefinition = getZeebeTaskDefinition(bo);
        return taskDefinition?.type || taskDefinition?.$attrs?.["zeebe:type"] || taskDefinition?.$attrs?.type ||
            zeebeTaskTypesRef.current[bo.id] || "";
    }

    function getZeebeFormDefinition(bo = {}) {
        return (bo.extensionElements?.values || []).find(value =>
            value?.$type === "zeebe:FormDefinition" ||
            value?.$type?.endsWith(":FormDefinition") ||
            value?.$attrs?.externalReference ||
            value?.$attrs?.externalFormReference ||
            value?.$attrs?.["zeebe:externalFormReference"],
        );
    }

    function getZeebeExternalFormReference(bo = {}) {
        const formDefinition = getZeebeFormDefinition(bo);
        return formDefinition?.externalReference ||
            formDefinition?.$attrs?.externalReference ||
            formDefinition?.externalFormReference ||
            formDefinition?.$attrs?.externalFormReference ||
            formDefinition?.$attrs?.["zeebe:externalFormReference"] ||
            zeebeFormReferencesRef.current[bo.id] || "";
    }

    function ensureZeebeUserTask(bo) {
        const moddle = viewerInstanceRef.current?.get("moddle");
        if (!moddle) return;
        const values = bo.extensionElements?.values || [];
        const existingUserTask = values.find(value => value?.$type === "zeebe:UserTask");
        const userTask = existingUserTask || moddle.createAny(
            "zeebe:UserTask",
            "http://camunda.org/schema/zeebe/1.0",
            {},
        );
        const withoutUserTask = values.filter(value => value !== userTask);
        const formIndex = withoutUserTask.findIndex(value =>
            value?.$type === "zeebe:FormDefinition" ||
            value?.$type?.endsWith(":FormDefinition") ||
            value?.$attrs?.externalReference ||
            value?.$attrs?.externalFormReference,
        );
        const insertAt = formIndex < 0 ? withoutUserTask.length : formIndex;
        withoutUserTask.splice(insertAt, 0, userTask);
        if (!bo.extensionElements) {
            bo.extensionElements = moddle.create("bpmn:ExtensionElements", { values: [userTask] });
        } else {
            bo.extensionElements.values = withoutUserTask;
        }
    }

    function setZeebeExternalFormReference(bo, value) {
        const moddle = viewerInstanceRef.current?.get("moddle");
        if (!moddle) return;
        const formDefinition = getZeebeFormDefinition(bo);
        const formValue = String(value || "").trim();
        const values = bo.extensionElements?.values || [];
        const withoutFormDefinitions = values.filter(item => item !== formDefinition);

        if (!formValue) {
            if (bo.extensionElements) bo.extensionElements.values = withoutFormDefinitions;
            return;
        }

        const nextFormDefinition = formDefinition || moddle.createAny(
            "zeebe:FormDefinition",
            "http://camunda.org/schema/zeebe/1.0",
            {},
        );
        nextFormDefinition.externalReference = formValue;
        delete nextFormDefinition.externalFormReference;
        nextFormDefinition.$attrs = {
            ...(nextFormDefinition.$attrs || {}),
            externalReference: formValue,
        };
        delete nextFormDefinition.$attrs.externalFormReference;
        if (!bo.extensionElements) {
            bo.extensionElements = moddle.create("bpmn:ExtensionElements", { values: [nextFormDefinition] });
        } else if (!formDefinition) {
            bo.extensionElements.values = [...withoutFormDefinitions, nextFormDefinition];
        }
    }

    function parseZeebeTaskTypes(xml) {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        return Object.fromEntries(
            Array.from(doc.getElementsByTagNameNS("*", "serviceTask")).map(task => {
                const taskDefinition = Array.from(task.getElementsByTagNameNS("*", "taskDefinition"))[0];
                return [task.getAttribute("id") || "", taskDefinition?.getAttribute("type") || ""];
            }).filter(([id, type]) => id && type),
        );
    }

    function parseCamunda8UserTaskMetadata(xml) {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        const formReferences = {};
        const candidateGroups = {};
        Array.from(doc.getElementsByTagNameNS("*", "userTask")).forEach(task => {
            const id = task.getAttribute("id") || "";
            if (!id) return;
            const formDefinition = Array.from(task.getElementsByTagNameNS("*", "formDefinition"))[0];
            const formReference = formDefinition?.getAttribute("externalReference") ||
                formDefinition?.getAttribute("externalFormReference") || "";
            const group = task.getAttribute("camunda:candidateGroups") ||
                task.getAttribute("candidateGroups") || "";
            if (formReference) formReferences[id] = formReference;
            if (group) candidateGroups[id] = group;
        });
        return { formReferences, candidateGroups };
    }

    function getTaskConfigurationIssues(element) {
        const bo = element?.businessObject || {};
        const attrs = bo.$attrs || {};
        if (element?.type === "bpmn:UserTask") {
            const assignee = bo.assignee || bo.candidateUsers || bo.candidateGroups ||
                attrs["camunda:assignee"] || attrs["camunda:candidateUsers"] || attrs["camunda:candidateGroups"] ||
                attrs["activiti:assignee"] || attrs["activiti:candidateUsers"] || attrs["activiti:candidateGroups"] ||
                camundaCandidateGroupsRef.current[bo.id];
            const formKey = bo.formKey || attrs["camunda:formKey"] || attrs["activiti:formKey"] ||
                getZeebeExternalFormReference(bo);
            return [!assignee && "assignment", !formKey && "form"].filter(Boolean);
        }
        if (element?.type !== "bpmn:ServiceTask") return [];

        return getZeebeTaskType(bo) ? [] : ["task type (optional)"];
    }

    function getMissingTaskConfigurations() {
        return allElementsRef.current
            .filter(element => element.type === "bpmn:UserTask" || element.type === "bpmn:ServiceTask")
            .map(element => ({ element, missing: getTaskConfigurationIssues(element) }))
            .filter(item => item.element.type === "bpmn:UserTask")
            .filter(item => item.missing.length);
    }

    function getTaskConfigurationWarnings() {
        return allElementsRef.current
            .filter(element => element.type === "bpmn:UserTask" || element.type === "bpmn:ServiceTask")
            .map(element => ({ element, missing: getTaskConfigurationIssues(element) }))
            .filter(item => item.missing.length);
    }

    function refreshConfigurationMarkers(viewer = viewerInstanceRef.current) {
        if (!viewer) return;
        const canvas = viewer.get("canvas");
        allElementsRef.current
            .filter(element => element.type === "bpmn:UserTask" || element.type === "bpmn:ServiceTask")
            .forEach(element => canvas.removeMarker(element.id, "proc-task-missing-config"));
        allElementsRef.current
            .filter(element => element.type === "bpmn:ServiceTask")
            .forEach(element => canvas.removeMarker(element.id, "proc-task-optional-missing"));
        getTaskConfigurationWarnings().forEach(({ element }) => canvas.addMarker(
            element.id,
            element.type === "bpmn:ServiceTask" ? "proc-task-optional-missing" : "proc-task-missing-config",
        ));
    }

    function parseProcessesFromXml(xml) {
        const parser = new DOMParser();
        const doc    = parser.parseFromString(xml, "application/xml");
        let elems    = Array.from(
            doc.getElementsByTagNameNS("http://www.omg.org/spec/BPMN/20100524/MODEL", "process"),
        );
        if (elems.length === 0) elems = Array.from(doc.getElementsByTagName("bpmn:process"));
        if (elems.length === 0) elems = Array.from(doc.getElementsByTagName("process"));
        return elems
            .map(p => ({
                id:   p.getAttribute("id") || "",
                name: p.getAttribute("name") || p.getAttribute("id") || "",
            }))
            .filter(p => p.id);
    }

    function extractElements(viewer, initialProcessId) {
        try {
            const registry = viewer.get("elementRegistry");
            const all      = registry.getAll().filter(e => e.type !== "label");
            allElementsRef.current = all;

            const pid      = initialProcessId || getProcessId(all[0]?.businessObject) || "";
            const filtered = pid ? all.filter(e => getProcessId(e.businessObject) === pid) : all;
            setElementsMap({
                userTasks:    filtered.filter(e => e.type === "bpmn:UserTask"),
                serviceTasks: filtered.filter(e => e.type === "bpmn:ServiceTask"),
                variables:    filtered.filter(e => e.type === "bpmn:DataObjectReference"),
                startEvents:  filtered.filter(e => e.type === "bpmn:StartEvent"),
            });
            refreshConfigurationMarkers(viewer);
        } catch (err) {
            console.error("Element extraction error:", err);
        }
    }

    function switchToProcess(processId) {
        setActiveProcessId(processId);
        const filtered = processId
            ? allElementsRef.current.filter(e => getProcessId(e.businessObject) === processId)
            : allElementsRef.current;
        setElementsMap({
            userTasks:    filtered.filter(e => e.type === "bpmn:UserTask"),
            serviceTasks: filtered.filter(e => e.type === "bpmn:ServiceTask"),
            variables:    filtered.filter(e => e.type === "bpmn:DataObjectReference"),
            startEvents:  filtered.filter(e => e.type === "bpmn:StartEvent"),
        });
    }

    async function fetchAndLoadBpmn(url) {
        if (!url || !selectedItem.process_file) return;
        setXmlLoading(true);
        try {
            const res = await fetch(url + "?a=" + Date.now());
            if (!res.ok) throw new Error("HTTP " + res.status);
            const xml = await res.text();
            currentXmlRef.current = xml;
            zeebeTaskTypesRef.current = parseZeebeTaskTypes(xml);
            const userTaskMetadata = parseCamunda8UserTaskMetadata(xml);
            zeebeFormReferencesRef.current = userTaskMetadata.formReferences;
            camundaCandidateGroupsRef.current = userTaskMetadata.candidateGroups;
            setXmlDirty(false);

            const procs   = parseProcessesFromXml(xml);
            setBpmnProcesses(procs);
            const firstId = procs[0]?.id || "";
            setActiveProcessId(firstId);

            const viewer = viewerInstanceRef.current;
            if (viewer) {
                await viewer.importXML(xml);
                viewer.get("canvas").zoom("fit-viewport");
                extractElements(viewer, firstId);
            }
        } catch (err) {
            console.error("BPMN fetch error:", err);
            setStatus("Failed to load BPMN diagram", "error");
        } finally {
            setXmlLoading(false);
        }
    }

    /* ═══════════════════════════════════════════════════════════════════
       Reference data (groups / users / forms / AI agents)
    ═══════════════════════════════════════════════════════════════════ */
    async function loadRefData(force = false) {
        if (refDataLoaded && !force) return;
        setPropLoading(true);
        try {
            const res = await axios.post(API_URL + "?service.key=masterKey.tenantData", {
                dataKeys: [
                    { serviceParams: "", dataKey: "groups",   serviceKey: "sys.console.dir.group", mode: "formData" },
                    { serviceParams: "", dataKey: "users",    serviceKey: "sys.user.list",          mode: "formData" },
                    { serviceParams: "", dataKey: "formList", serviceKey: "sys.list.forms",         mode: "formData" },
                    { serviceParams: "", dataKey: "agents",   serviceKey: "ai.agent.list",          mode: "formData" },
                ],
            });
            if (res.data.C_STATUS === "SUCCESS") {
                const d = res.data.C_DATA;
                // Ensure group IDs are stored as strings so SearchableSelect
                // value comparison works correctly (select value is always string).
                setGroups(
                    (d.groups || []).map(g => ({
                        value: String(g.code || g.group_code || g.groupCode || g.name || g.id),
                        label: g.code || g.group_code || g.groupCode || g.name || String(g.id),
                    })),
                );
                setUsers(
                    (d.users || []).map(u => ({
                        value: u.username,
                        label: u.username,
                    })),
                );
                setFormList(
                    (d.formList || []).map(f => ({ value: f.form_key, label: f.name })),
                );
                setAiAgents(
                    (d.agents || []).map(a => ({
                        value: a.agent_key,
                        label: a.agent_name,
                        id:    a.id,
                    })),
                );
                setRefDataLoaded(true);
            }
        } catch (err) {
            console.error("Ref data load error:", err);
        } finally {
            setPropLoading(false);
        }
    }

    async function loadAiTasksForAgent(agentKey) {
        if (!agentKey) { setAiAgentTasks([]); return; }
        const agentRec = aiAgents.find(a => a.value === agentKey);
        const agentId  = agentRec?.id;
        if (!agentId) { setAiAgentTasks([]); return; }
        setAiTasksLoading(true);
        try {
            const res = await axios.post(API_URL + "?service.key=masterKey.tenantData", {
                dataKeys: [
                    { serviceParams: agentId, dataKey: "tasks", serviceKey: "ai.task.by.agent", mode: "formData" },
                ],
            });
            if (res.data.C_STATUS === "SUCCESS") {
                setAiAgentTasks(
                    (res.data.C_DATA?.tasks || []).map(t => ({
                        value: t.task_key,
                        label: t.task_name,
                    })),
                );
            }
        } catch (err) {
            console.error("Load AI tasks error:", err);
        } finally {
            setAiTasksLoading(false);
        }
    }

    /* ═══════════════════════════════════════════════════════════════════
       Record form handlers
    ═══════════════════════════════════════════════════════════════════ */
    function handleChange(event) {
        const { name, type, value, checked } = event.target;
        setSelectedItem(prev => ({
            ...prev,
            [name]: type === "checkbox" ? (checked ? "YES" : "NO") : value,
        }));
        setDeployPending(true);
    }

    const handleProcessSelected = proc => {
        setSelectedItem(prev => ({
            ...prev,
            title:          proc.name,
            process_def_key: proc.id,
        }));
        setDeployPending(true);
    };

    function handleDeleteFileClick(event) {
        const fileName = selectedItem.process_file;
        if (window.confirm(`You cannot undo deleting "${fileName}". Are you sure?`)) {
            setFileStatus("deleted");
            setProcesses([]);
            currentXmlRef.current  = null;
            allElementsRef.current = [];
            zeebeTaskTypesRef.current = {};
            zeebeFormReferencesRef.current = {};
            camundaCandidateGroupsRef.current = {};
            setBpmnProcesses([]);
            setActiveProcessId("");
            setElementsMap({ userTasks: [], serviceTasks: [], variables: [], startEvents: [] });
            setSelectedItem(prev => ({ ...prev, process_def_key: "", process_file: "" }));
            event.target.value = "";
            deleteFromServer(fileName, "");
            setDeployPending(true);
        }
    }

    const handleFileUpload = event => {
        const selectedFile = event.target.files[0];
        if (!selectedFile) return;
        const fileName   = selectedFile.name;
        const fileReader = new FileReader();

        fileReader.onload = fileLoadedEvent => {
            const content     = fileLoadedEvent.target.result;
            const encodedData = content.split("base64,")[1] || "";

            const xmlText = atob(encodedData);
            const parsed  = parseProcessesFromXml(xmlText);
            zeebeTaskTypesRef.current = parseZeebeTaskTypes(xmlText);
            const userTaskMetadata = parseCamunda8UserTaskMetadata(xmlText);
            zeebeFormReferencesRef.current = userTaskMetadata.formReferences;
            camundaCandidateGroupsRef.current = userTaskMetadata.candidateGroups;
            setProcesses(parsed);
            setBpmnProcesses(parsed);
            const firstId = parsed[0]?.id || "";
            setActiveProcessId(firstId);
            if (parsed.length > 0) handleProcessSelected(parsed[0]);

            // Load into already-mounted viewer immediately
            currentXmlRef.current = xmlText;
            const viewer = viewerInstanceRef.current;
            if (viewer) {
                viewer
                    .importXML(xmlText)
                    .then(() => {
                        viewer.get("canvas").zoom("fit-viewport");
                        extractElements(viewer, firstId);
                    })
                    .catch(err => console.error("BPMN local import error:", err));
            }

            setDeployPending(true);

            // Always stage the file locally; saveData flushes it when Save Draft
            // is clicked.  Uploading immediately for existing records would
            // change file_url, re-trigger fetchAndLoadBpmn, and overwrite
            // currentXmlRef with the server copy — wiping any pending property
            // changes the user applied before clicking Save Draft.
            pendingFileRef.current = { fileName, encodedData };
        };

        fileReader.readAsDataURL(selectedFile);
        setSelectedItem(prev => ({ ...prev, process_file: fileName }));
    };

    /* ═══════════════════════════════════════════════════════════════════
       Server calls
    ═══════════════════════════════════════════════════════════════════ */
    async function uploadFilesToServer(fileName, encodedData, savedRecord = null) {
        const base = savedRecord || selectedItem;
        const rid  = base.id || "new";
        const request = {
            data: [{
                formId:   DB_TABLE,
                entity:   DB_TABLE,
                action:   "update",
                id:       rid,
                formData: { ...base, id: rid, process_file: fileName },
                fileData: [{ fileName, content: encodedData }],
            }],
        };
        const response = await axios.post(API_URL + "?service.key=update.formData", request);
        if (response.status === 200 && response.data.C_STATUS === "SUCCESS") {
            const res = response.data.C_DATA[0];
            if (res) {
                const { id: recordId, process_file: pf } = res.formData;
                setSelectedItem(prev => ({
                    ...prev,
                    id:           recordId,
                    process_file: pf,
                    file_url:     `${FILE_URL}/${DB_TABLE}/${recordId}/${pf}`,
                }));
                setFileStatus("");
            }
        }
    }

    async function deleteFromServer(fileName, encodedData) {
        const rid = selectedItem.id || "new";
        const request = {
            data: [{
                formId:   DB_TABLE,
                entity:   DB_TABLE,
                action:   "update",
                id:       rid,
                formData: { ...selectedItem, id: rid, process_file: "" },
                fileData: [{ fileName, content: encodedData }],
            }],
        };
        const response = await axios.post(API_URL + "?service.key=update.formData", request);
        if (response.status === 200 && response.data.C_STATUS === "SUCCESS") {
            const res = response.data.C_DATA[0];
            if (res) {
                const { id: recordId, process_file: pf } = res.formData;
                setSelectedItem(prev => ({
                    ...prev,
                    id:           recordId,
                    process_file: pf,
                    file_url:     `${FILE_URL}/${DB_TABLE}/${recordId}/${pf}`,
                }));
            }
        }
    }

    async function saveData(item) {
        const fieldsData = {
            ...item,
            processes,
            process_engine_type: PROCESS_ENGINE_TYPE,
        };
        const pending    = pendingFileRef.current;

        const entry = {
            formId:   DB_TABLE,
            entity:   DB_TABLE,
            action:   "update",
            id:       fieldsData.id || "new",
            formData: {
                ...fieldsData,
                id: fieldsData.id || "new",
                ...(pending ? { process_file: pending.fileName } : {}),
            },
        };
        if (pending) {
            entry.fileData = [{ fileName: pending.fileName, content: pending.encodedData }];
        }

        try {
            const response = await axios.post(
                API_URL + "?service.key=update.formData",
                { data: [entry] },
            );
            if (response.status === 200) {
                const saved = response.data?.C_DATA?.[0]?.formData || fieldsData;
                if (pending) {
                    pendingFileRef.current = null;
                    saved.file_url = `${FILE_URL}/${DB_TABLE}/${saved.id}/${saved.process_file}`;
                }
                setSelectedItem(prev => ({ ...prev, ...saved }));
                setFormStatus(STATUS.update);
                setDeployPending(true);
                setXmlDirty(false);
                onGetData();
                setStatus("Record saved");
                return saved;
            }
        } catch (e) {
            console.error("saveData error:", e);
            setStatus("Failed to save record", "error");
            throw e;
        }
        return null;
    }

    const deployProcess = async proc => {
        const missingConfigurations = getMissingTaskConfigurations();
        if (missingConfigurations.length) {
            setStatus(`Configure ${missingConfigurations.length} highlighted task${missingConfigurations.length === 1 ? "" : "s"} before deployment`, "error");
            refreshConfigurationMarkers();
            return;
        }
        const process_engine = appContext?.tenantSubscription?.process_engine;
        const request = {
            id:                proc.id,
            entity:            DB_TABLE,
            fileName:          proc.process_file,
            mainProcessDefKey: proc.process_def_key,
            process_engine,
        };
        setDeploying(true);
        try {
            const resourceResponse = await fetch(
                fileUrl + "?a=" + Date.now(),
            );
            if (!resourceResponse.ok) throw new Error("Unable to load the BPMN resource for deployment");
            const resource = await resourceResponse.blob();
            const multipartRequest = new FormData();
            multipartRequest.append("method", "POST");
            multipartRequest.append("path", "/v2/deployments");
            multipartRequest.append("data", JSON.stringify(request));
            multipartRequest.append("resources", resource, proc.process_file);

            const res = await axios.post(C8_API_URL, multipartRequest);
            if (res.data?.status === "ERROR") {
                throw new Error(res.data.message || res.data.data?.detail || "Camunda 8 deployment failed");
            }
            const responseData = res.data?.data || res.data?.C_DATA || res.data;
            const deploymentData = responseData?.deployment || responseData?.deployments?.[0] || responseData;
            const processDefinition = deploymentData?.processDefinition || {};
            if (res.status >= 200 && res.status < 300 && responseData) {
                const data = {
                    version: responseData.version || deploymentData?.version ||
                        processDefinition.processDefinitionVersion || deploymentData?.processDefinitionVersion,
                    process_id: responseData.process_id || deploymentData?.process_id ||
                        processDefinition.processDefinitionId || processDefinition.processDefinitionKey ||
                        deploymentData?.processDefinitionId || deploymentData?.processDefinitionKey,
                    deployment: responseData.deployment || {
                        deploymentKey: responseData.deploymentKey || deploymentData?.deploymentKey || "",
                        tenantId: responseData.tenantId || deploymentData?.tenantId || "",
                        processDefinition,
                    },
                };
                await saveData({
                    ...proc,
                    version:    data.version,
                    process_id: data.process_id,
                    deployment: data.deployment,
                    status:     "DEPLOYED",
                });
                setDeployPending(false);
                setStatus("Process deployed successfully");
            } else {
                setStatus("Deployment failed", "error");
            }
        } catch (err) {
            console.error("Deploy error:", err);
            setStatus("Deployment failed", "error");
        } finally {
            setDeploying(false);
        }
    };

    /* ═══════════════════════════════════════════════════════════════════
       Property editor — inputParameter helpers
    ═══════════════════════════════════════════════════════════════════ */

    /** Read all camunda:inputParameter elements as a plain {name→value} map. */
    function getInputParamMap(bo) {
        const ext = bo?.extensionElements;
        if (!ext) return {};
        const io = (ext.values || []).find(v => v.$type === "camunda:InputOutput");
        if (!io) return {};
        return Object.fromEntries((io.inputParameters || []).map(p => [p.name, p.value ?? ""]));
    }

    /**
     * Replace the camunda:InputOutput block on bo with new inputParameters
     * built from paramsObj {name: value}.  Entries with undefined/null value
     * are skipped so callers can use spread to omit optional keys cleanly.
     */
    function setInputParams(bo, paramsObj) {
        const moddle = viewerInstanceRef.current?.get("moddle");
        if (!moddle) return;

        const inputParameters = Object.entries(paramsObj)
            .filter(([, v]) => v !== undefined && v !== null && v !== "")
            .map(([name, value]) =>
                moddle.create("camunda:InputParameter", { name, value: String(value) }),
            );

        const io = moddle.create("camunda:InputOutput", { inputParameters });

        if (!bo.extensionElements) {
            bo.extensionElements = moddle.create("bpmn:ExtensionElements", { values: [io] });
        } else {
            bo.extensionElements.values = [
                ...(bo.extensionElements.values || []).filter(v => v.$type !== "camunda:InputOutput"),
                io,
            ];
        }

        // Clean up legacy $attrs written by the old approach
        const legacyKeys = ["s2aAgentKey","s2aTaskKey","s2aPayload","s2aParams",
                            "s2aAppServiceKey","s2aAppServiceConfig"];
        if (bo.$attrs) legacyKeys.forEach(k => delete bo.$attrs[k]);
    }

    /* ═══════════════════════════════════════════════════════════════════
       Property editor
    ═══════════════════════════════════════════════════════════════════ */
    function openPropModal(type, element, subType) {
        const bo    = element.businessObject;
        const attrs = bo.$attrs || {};
        let init    = {};

        if (type === "userTasks" && subType === "assignee") {
            // After camunda-bpmn-moddle re-import, values land on bo directly
            const grp = String(bo.candidateGroups || attrs["camunda:candidateGroups"] || attrs["activiti:candidateGroups"] || "");
            const usr = String(bo.assignee || bo.candidateUsers || attrs["camunda:assignee"] || attrs["camunda:candidateUsers"] || attrs["activiti:assignee"] || attrs["activiti:candidateUsers"] || "");
            const val = grp !== "" ? grp : usr;
            const isExpr = /^\$\{|^#\{/.test(val);
            init = { assigneeType: isExpr ? "expression" : (grp !== "" ? "group" : "user"), assignee: val };

        } else if ((type === "userTasks" || type === "startEvent") && subType === "form") {
            const fk = bo.formKey || attrs["camunda:formKey"] || attrs["activiti:formKey"] ||
                getZeebeExternalFormReference(bo);
            init = { formKey: fk, formType: /^\$\{|^#\{/.test(fk) ? "expression" : "key" };

        } else if (type === "serviceTasks") {
            // Read from camunda:inputParameter elements.
            // New format: all config stored in "appflexor.worker.meta" JSON param.
            // Legacy formats: s2aAgentKey / s2aAppServiceKey / kafka.topic kept for backward compat.
            const ip    = getInputParamMap(bo);
            const topic = bo.topic || attrs["camunda:topic"] || "";

            // Parse appflexor.worker.meta (new format)
            let meta = {};
            try { if (ip["appflexor.worker.meta"]) meta = JSON.parse(ip["appflexor.worker.meta"]); }
            catch (_) { /* keep empty */ }

            const workerTitle       = meta.title       || "";
            const workerDescription = meta.description || "";

            if (topic === "appflexor.ai.agent") {
                // New AI Agent format
                const agentKey = meta.agentKey || "";
                const taskKey  = meta.taskKey  || "";
                const result = meta.result || "";
                const reserved = new Set(["appflexor.worker.meta"]);
                const params = Object.entries(ip)
                    .filter(([k]) => !reserved.has(k))
                    .map(([key, value]) => ({ key, value }));
                init = { serviceType: "ai", workerTitle, workerDescription, agentKey, taskKey, result, params };

            } else if (isAppServiceTopic(topic)) {
                // New App Service format
                const appServiceKey = meta.service || getAppServiceKeyFromTopic(topic) || "";
                const appConfig     = meta.serviceConfig || {};
                const reserved = new Set(["appflexor.worker.meta"]);
                const params = Array.isArray(meta.params)
                    ? meta.params
                    : Object.entries(ip)
                        .filter(([k]) => !reserved.has(k))
                        .map(([key, value]) => ({ key, value }));
                init = { serviceType: "app", workerTitle, workerDescription, appServiceKey, appConfig, params };

            } else if (topic === "appflexor.connector" && ip["appflexor.worker.meta"]) {
                // New Connector format (meta present)
                const workerTopic = meta["connector.topic"] || "";
                const reserved = new Set(["appflexor.worker.meta"]);
                const params = Object.entries(ip)
                    .filter(([k]) => !reserved.has(k))
                    .map(([key, value]) => ({ key, value }));
                init = { serviceType: "external", workerTitle, workerDescription, workerTopic, params };

            } else if (ip["s2aAgentKey"] || attrs["s2aAgentKey"]) {
                // Legacy AI Agent (topic: ai.agent.task)
                const agentKey = ip["s2aAgentKey"] || attrs["s2aAgentKey"] || "";
                const taskKey  = ip["s2aTaskKey"]  || attrs["s2aTaskKey"]  || "";
                const dataKey  = ip["s2aResultKey"] || attrs["s2aResultKey"] || "";
                const metaKeys = new Set(["s2aAgentKey", "s2aTaskKey"]);
                let params = Object.entries(ip)
                    .filter(([k]) => !metaKeys.has(k))
                    .map(([key, value]) => ({ key, value }));
                if (params.length === 0 && attrs["s2aPayload"]) {
                    try {
                        params = Object.entries(JSON.parse(attrs["s2aPayload"]))
                            .map(([k, v]) => ({ key: k, value: v }));
                    } catch (_) { /* keep empty */ }
                }
                init = { serviceType: "ai", workerTitle: "", workerDescription: "", agentKey, taskKey, dataKey, params };

            } else if (ip["s2aAppServiceKey"] || attrs["s2aAppServiceKey"]) {
                // Legacy App Service (topic: app.service.api)
                const appServiceKey = ip["s2aAppServiceKey"] || attrs["s2aAppServiceKey"] || "";
                let appConfig = {};
                const rawCfg = ip["s2aAppServiceConfig"] || attrs["s2aAppServiceConfig"] || "";
                try { if (rawCfg) appConfig = JSON.parse(rawCfg); } catch (_) { /* keep empty */ }
                init = { serviceType: "app", workerTitle: "", workerDescription: "", appServiceKey, appConfig, params: [] };

            } else {
                // AppFlexor Connector — legacy: kafka.topic param
                const workerTopic = ip["kafka.topic"] ||
                    (topic === "appflexor.connector" || topic === "kafka.connector" ? "" : topic);
                const reserved = new Set(["kafka.topic"]);
                let params = Object.entries(ip)
                    .filter(([k]) => !reserved.has(k))
                    .map(([key, value]) => ({ key, value }));
                if (params.length === 0 && attrs["s2aParams"]) {
                    try {
                        params = Object.entries(JSON.parse(attrs["s2aParams"]))
                            .filter(([k]) => k !== "kafka.topic" && k !== "worker.topic")
                            .map(([key, value]) => ({ key, value }));
                    } catch (_) { /* keep empty */ }
                }
                init = { serviceType: "external", workerTitle: "", workerDescription: "", workerTopic, params };
            }

        } else if (type === "variables") {
            init = { name: bo.name || "" };
        }
        setPropForm(init);
        setPropModal({ type, subType, element, title: bo.name || element.id });
        loadRefData();
    }

    async function savePropChanges() {
        const { type, subType, element } = propModal;
        const bo = element.businessObject;
        if (!bo.$attrs) bo.$attrs = {};

        if (type === "userTasks" && subType === "assignee") {
            ensureZeebeUserTask(bo);
            if (!String(propForm.assignee || "").trim()) {
                setPropModal(null);
                return;
            }
            if (propForm.assigneeType === "group") {
                bo.candidateGroups = propForm.assignee;
                bo.assignee = undefined;
                bo.candidateUsers = undefined;
            } else {
                bo.assignee = propForm.assignee;
                bo.candidateGroups = undefined;
                bo.candidateUsers = undefined;
            }
            // Clean up any legacy $attrs duplicates
            delete bo.$attrs["camunda:candidateGroups"];
            delete bo.$attrs["camunda:candidateUsers"];
            delete bo.$attrs["activiti:candidateGroups"];
            delete bo.$attrs["activiti:candidateUsers"];
            delete bo.$attrs["camunda:assignee"];
            delete bo.$attrs["activiti:assignee"];

        } else if ((type === "userTasks" || type === "startEvent") && subType === "form") {
            if (type === "userTasks") ensureZeebeUserTask(bo);
            setZeebeExternalFormReference(bo, propForm.formKey);

        } else if (type === "serviceTasks") {
            bo.type = "external";

            // Auto-generate title from current form state (mirrors computeAutoTitle in PropertyEditorModal)
            function computeAutoTitle() {
                const svcKey = propForm.appServiceKey || "";
                const cfg    = propForm.appConfig    || {};
                if (propForm.serviceType === "ai") {
                    const agentLabel = aiAgents.find(a => a.value === propForm.agentKey)?.label || propForm.agentKey || "";
                    const taskLabel  = aiAgentTasks.find(t => t.value === propForm.taskKey)?.label || propForm.taskKey || "";
                    if (agentLabel && taskLabel) return `AI Agent (${agentLabel}: ${taskLabel})`;
                    if (agentLabel)              return `AI Agent (${agentLabel})`;
                    return "AI Agent";
                }
                if (propForm.serviceType === "app") {
                    const svcName = svcKey === "get.formData"    ? "API Query"
                                  : svcKey === "update.formData" ? "API Trigger"
                                  : "Send Email";
                    const serviceKeyCount = getAppServiceKeyCount(cfg, svcKey);
                    const detail = serviceKeyCount
                        ? `${serviceKeyCount} service key${serviceKeyCount === 1 ? "" : "s"}`
                        : "";
                    return detail ? `App Service (${svcName}: ${detail})` : `App Service (${svcName})`;
                }
                // AppFlexor Connector
                const topic = propForm.workerTopic || "";
                return topic ? `AppFlexor Connector (${topic})` : "AppFlexor Connector";
            }

            // Build appflexor.worker.meta with auto-title + description + type-specific config
            const meta = {};
            const autoTitle = computeAutoTitle();
            if (autoTitle)                  meta.title       = autoTitle;
            if (propForm.workerDescription) meta.description = propForm.workerDescription;

            // User-defined input parameters (Add Parameter rows)
            const extraParams = Object.fromEntries(
                (propForm.params || [])
                    .filter(p => p.key.trim())
                    .map(p => [p.key.trim(), p.value]),
            );

            if (propForm.serviceType === "ai") {
                bo.topic = "appflexor.ai.agent";
                if (propForm.agentKey) meta.agentKey = propForm.agentKey;
                if (propForm.taskKey)  meta.taskKey  = propForm.taskKey;
                const resultVar = (propForm.result || "").trim();
                if (resultVar) meta.result = resultVar;
                setInputParams(bo, {
                    "appflexor.worker.meta": JSON.stringify(meta),
                    ...extraParams,
                });

            } else if (propForm.serviceType === "app") {
                bo.topic = getAppServiceTopic();
                meta.service = propForm.appServiceKey || "";
                meta.serviceConfig = getAppServiceConfig(propForm.appConfig || {}, meta.service);
                const appParams = (propForm.params || []).filter(param => param.key?.trim());
                if (appParams.length) meta.params = appParams;
                setInputParams(bo, {
                    "appflexor.worker.meta": JSON.stringify(meta),
                });

            } else {
                bo.topic = "appflexor.connector";
                if (propForm.workerTopic) meta["connector.topic"] = propForm.workerTopic;
                setInputParams(bo, {
                    "appflexor.worker.meta": JSON.stringify(meta),
                    ...extraParams,
                });
            }

        } else if (type === "variables") {
            bo.name = propForm.name;
        }

        refreshConfigurationMarkers();

        // Serialize XML and stage for deferred upload — flushed when Save Draft is clicked
        try {
            const { xml } = await viewerInstanceRef.current.saveXML({ format: true });
            currentXmlRef.current = xml;
            setXmlDirty(true);
            setDeployPending(true);

            const xmlBytes = new TextEncoder().encode(xml);
            let binary = "";
            xmlBytes.forEach(b => { binary += String.fromCharCode(b); });
            const encodedXml = btoa(binary);

            // Merge into pendingFileRef so saveData always has one place to look
            if (pendingFileRef.current) {
                // New record: update the encoded content but keep the fileName
                pendingFileRef.current = { ...pendingFileRef.current, encodedData: encodedXml };
            } else {
                // Existing record: stage the updated XML for upload on next save
                pendingFileRef.current = { fileName: selectedItem.process_file, encodedData: encodedXml };
            }

            setStatus("Properties updated — click Save Draft to persist", "info");
            setPropModal(null);
        } catch (err) {
            console.error("saveXML error:", err);
            setStatus("Failed to apply properties", "error");
        }
    }

    /* ═══════════════════════════════════════════════════════════════════
       Close / discard
    ═══════════════════════════════════════════════════════════════════ */
    function clearTaskConfiguration(element) {
        setClearConfirmTask(element);
    }

    async function confirmClearTaskConfiguration() {
        const element = clearConfirmTask;
        if (!element) return;
        setClearConfirmTask(null);
        const bo = element.businessObject;
        if (!bo.$attrs) bo.$attrs = {};
        if (element.type === "bpmn:UserTask") {
            bo.assignee = undefined;
            bo.candidateUsers = undefined;
            bo.candidateGroups = undefined;
            bo.formKey = undefined;
            setZeebeExternalFormReference(bo, "");
            [
                "camunda:assignee", "camunda:candidateUsers", "camunda:candidateGroups", "camunda:formKey",
                "activiti:assignee", "activiti:candidateUsers", "activiti:candidateGroups", "activiti:formKey",
            ].forEach(key => delete bo.$attrs[key]);
        } else if (element.type === "bpmn:ServiceTask") {
            bo.topic = undefined;
            bo.type = undefined;
            bo.class = undefined;
            bo.delegateExpression = undefined;
            bo.expression = undefined;
            if (bo.extensionElements?.values) {
                bo.extensionElements.values = bo.extensionElements.values.filter(value => value.$type !== "camunda:InputOutput");
            }
            [
                "camunda:topic", "camunda:type", "camunda:class", "camunda:delegateExpression", "camunda:expression",
                "activiti:class", "activiti:delegateExpression", "activiti:expression",
                "s2aAgentKey", "s2aTaskKey", "s2aResultKey", "s2aPayload", "s2aParams",
                "s2aAppServiceKey", "s2aAppServiceConfig",
            ].forEach(key => delete bo.$attrs[key]);
        }

        refreshConfigurationMarkers();
        setElementsMap(previous => ({ ...previous }));
        try {
            const { xml } = await viewerInstanceRef.current.saveXML({ format: true });
            currentXmlRef.current = xml;
            setXmlDirty(true);
            setDeployPending(true);
            const xmlBytes = new TextEncoder().encode(xml);
            let binary = "";
            xmlBytes.forEach(byte => { binary += String.fromCharCode(byte); });
            const encodedData = btoa(binary);
            pendingFileRef.current = { ...(pendingFileRef.current || {}), fileName: pendingFileRef.current?.fileName || selectedItem.process_file, encodedData };
            setStatus("Task configuration cleared — click Save Draft to persist", "info");
        } catch (error) {
            console.error("clear task configuration error:", error);
            setStatus("Failed to clear task configuration", "error");
        }
    }

    function handleCloseClick() {
        if (formStatus === STATUS.create && selectedItem.id !== "") {
            setShowDiscardModal(true);
        } else {
            onClose();
        }
    }

    async function handleDiscardConfirm() {
        try {
            const response = await axios.post(API_URL + "?service.key=update.formData", {
                data: [{ id: selectedItem.id, formId: DB_TABLE, entity: DB_TABLE, action: "delete" }],
            });
            if (response.data.C_STATUS === "SUCCESS") {
                onGetData();
                setShowDiscardModal(false);
                onClose();
            }
        } catch (err) {
            console.error("Discard error:", err);
        }
    }

    /* ═══════════════════════════════════════════════════════════════════
       Element-tab chip helpers
    ═══════════════════════════════════════════════════════════════════ */
    function resolveAssigneeLabel(elem) {
        const bo    = elem.businessObject || {};
        const attrs = bo.$attrs || {};
        // Convert to string to handle numeric IDs returned by the API
        const grp = String(bo.candidateGroups || attrs["camunda:candidateGroups"] || attrs["activiti:candidateGroups"] || "");
        const assignedUser = String(bo.assignee || attrs["camunda:assignee"] || attrs["activiti:assignee"] || "");
        const candidateUsr = String(bo.candidateUsers || attrs["camunda:candidateUsers"] || attrs["activiti:candidateUsers"] || "");
        if (assignedUser) {
            const found = users.find(u => u.value === assignedUser);
            return { label: found ? found.label : assignedUser, type: "user" };
        }
        const split = value => value.split(",").map(item => item.trim()).filter(Boolean);
        const groupLabels = split(grp).map(value => groups.find(g => String(g.value) === value)?.label || value);
        const userLabels = split(candidateUsr).map(value => users.find(u => u.value === value)?.label || value);
        if (groupLabels.length || userLabels.length) {
            const label = [
                groupLabels.length ? `Groups: ${groupLabels.join(", ")}` : "",
                userLabels.length ? `Users: ${userLabels.join(", ")}` : "",
            ].filter(Boolean).join(" | ");
            return { label, type: groupLabels.length && userLabels.length ? "candidates" : groupLabels.length ? "group" : "user" };
        }
        return null;
    }

    function resolveFormLabel(elem) {
        const bo    = elem.businessObject || {};
        const attrs = bo.$attrs || {};
        const key   = bo.formKey || attrs["camunda:formKey"] || attrs["activiti:formKey"];
        if (!key) return null;
        const found = formList.find(f => f.value === key);
        return found ? found.label : key;
    }

    function elemDisplayName(elem) {
        const name = elem.businessObject?.name;
        return name && name.trim() ? name : elem.id;
    }

    function elemBadge(elem) {
        if (elem.type === "bpmn:Lane") return <span className="proc-type-badge badge-lane">Lane</span>;
        return null;
    }

    /* ═══════════════════════════════════════════════════════════════════
       Render helpers
    ═══════════════════════════════════════════════════════════════════ */
    function renderViewerPanel(mode) {
        const isMax        = mode === "maximize";
        const containerRef = isMax ? maxViewerRef : restoreViewerRef;

        return (
            <div className={`proc-viewer-wrap${isMax ? " proc-viewer-wrap--max" : ""}`}>
                <div className="proc-viewer-toolbar">
                    <div className="proc-viewer-toolbar-left">
                        <span className="proc-viewer-filename">
                            <i className="fa-solid fa-file-code me-1" />
                            {selectedItem.process_file || "No file loaded"}
                        </span>
                        {bpmnProcesses.length === 1 && (
                            <span className="proc-viewer-procname">
                                <i className="fa-solid fa-sitemap me-1" />
                                {bpmnProcesses[0].name || bpmnProcesses[0].id}
                            </span>
                        )}
                    </div>
                    <div className="d-flex gap-1 align-items-center flex-shrink-0">
                        {xmlLoading && (
                            <span className="proc-viewer-loading">
                                <i className="fa-solid fa-spinner fa-spin me-1" />Loading…
                            </span>
                        )}
                        {selectedItem.process_file && !isMax && (
                            <button
                                className="btn btn-outline-secondary btn-sm proc-viewer-icon-btn"
                                title="Expand viewer"
                                onClick={() => setToggleBpmnViewer("maximize")}>
                                <i className="fa-solid fa-expand" />
                            </button>
                        )}
                        {selectedItem.process_file && isMax && (
                            <button
                                className="btn btn-outline-secondary btn-sm proc-viewer-icon-btn"
                                title="Collapse viewer"
                                onClick={() => setToggleBpmnViewer("restore")}>
                                <i className="fa-solid fa-compress" />
                            </button>
                        )}
                        {selectedItem.process_file && (
                            <a
                                className="btn btn-outline-secondary btn-sm proc-viewer-icon-btn"
                                title="Download BPMN"
                                href={fileUrl}
                                download>
                                <i className="fa-solid fa-download" />
                            </a>
                        )}
                    </div>
                </div>
                <div
                    className={`proc-viewer-canvas${isMax ? " proc-viewer-canvas--max" : ""}`}
                    ref={containerRef}
                />
            </div>
        );
    }

    function renderElemTabs() {
        const currentElems = elementsMap[activeElemTab] || [];
        const isUserTasks  = activeElemTab === "userTasks";

        return (
            <div className="proc-elem-panel">
                <div className="proc-elem-nav d-flex">
                    {ELEM_TABS.map(tab => (
                        <button
                            key={tab.key}
                            className={`proc-elem-tab${activeElemTab === tab.key ? " active" : ""}`}
                            onClick={() => setActiveElemTab(tab.key)}>
                            <i className={`fa-solid ${tab.icon} me-1`} />
                            {tab.label}
                            <span className="proc-elem-count ms-1">
                                {(elementsMap[tab.key] || []).length}
                            </span>
                        </button>
                    ))}
                    {bpmnProcesses.length > 1 && (
                        <select
                            className="proc-process-select ms-auto"
                            value={activeProcessId}
                            onChange={e => switchToProcess(e.target.value)}
                            title="Switch process">
                            {bpmnProcesses.map(p => (
                                <option key={p.id} value={p.id}>{p.name || p.id}</option>
                            ))}
                        </select>
                    )}
                </div>

                <div className="proc-elem-body">
                    {currentElems.length === 0 ? (
                        <div className="proc-elem-empty">
                            {xmlLoading
                                ? <><i className="fa-solid fa-spinner fa-spin me-1" /> Loading diagram…</>
                                : isUserTasks
                                    ? <>No user tasks found in this diagram.</>
                                    : <>No {ELEM_TABS.find(t => t.key === activeElemTab)?.label.toLowerCase()} found.</>}
                        </div>
                    ) : (
                        <table className="proc-elem-table">
                            <thead>
                                <tr>
                                    <th>Name / ID</th>
                                    {isUserTasks && <th>Assigned User/Group</th>}
                                    {isUserTasks && <th>Associated Form</th>}
                                    {!isUserTasks && <th>Type</th>}
                                    <th style={{ width: isUserTasks ? "7rem" : activeElemTab === "serviceTasks" ? "5rem" : "3rem" }} />
                                </tr>
                            </thead>
                            <tbody>
                                {currentElems.map(elem => {
                                    const assignee  = isUserTasks ? resolveAssigneeLabel(elem) : null;
                                    const formLabel = isUserTasks ? resolveFormLabel(elem)     : null;
                                    const missingConfiguration = getTaskConfigurationIssues(elem);
                                    return (
                                        <tr
                                            key={elem.id}
                                            className={missingConfiguration.length
                                                ? elem.type === "bpmn:ServiceTask"
                                                    ? "proc-elem-row--optional-missing"
                                                    : "proc-elem-row--missing"
                                                : ""}
                                            title={missingConfiguration.length ? `Missing: ${missingConfiguration.join(", ")}` : undefined}>
                                            <td>
                                                <span className="proc-elem-name">{elemDisplayName(elem)}</span>
                                                {missingConfiguration.length > 0 && <i className="fa-solid fa-circle-exclamation ms-2 text-danger" aria-label={`Missing ${missingConfiguration.join(", ")}`} />}
                                                {elemBadge(elem)}
                                            </td>
                                            {isUserTasks && (
                                                <td>
                                                    {assignee ? (
                                                        <span className="proc-assignee-chip">
                                                            <i className={`fa-solid ${assignee.type === "group" || assignee.type === "candidates" ? "fa-users" : "fa-user"} me-1`} />
                                                            {assignee.label}
                                                        </span>
                                                    ) : (
                                                        <span className="proc-elem-unset">—</span>
                                                    )}
                                                </td>
                                            )}
                                            {isUserTasks && (
                                                <td>
                                                    {formLabel ? (
                                                        <span className="proc-form-chip">
                                                            <i className="fa-solid fa-file-lines me-1" />
                                                            {formLabel}
                                                        </span>
                                                    ) : (
                                                        <span className="proc-elem-unset">—</span>
                                                    )}
                                                </td>
                                            )}
                                            {!isUserTasks && (
                                                <td>
                                                    {(() => {
                                                        const bo2   = elem.businessObject;
                                                        const zeebeTaskType = getZeebeTaskType(bo2);
                                                        if (activeElemTab === "serviceTasks") {
                                                            return <span className={zeebeTaskType ? "proc-elem-type" : "proc-elem-unset"}>
                                                                zeebe:taskDefinition: {zeebeTaskType || "Not set"}
                                                            </span>;
                                                        }
                                                        const topic = bo2?.topic || bo2?.$attrs?.["camunda:topic"] || "";
                                                        const ip    = getInputParamMap(bo2);

                                                        // Parse appflexor.worker.meta (new format)
                                                        let meta = {};
                                                        try { if (ip["appflexor.worker.meta"]) meta = JSON.parse(ip["appflexor.worker.meta"]); }
                                                        catch (_) { /* keep empty */ }
                                                        const metaTitle = meta.title || "";

                                                        const metaDesc = meta.description || "";

                                                        // AI Agent — new & legacy topics
                                                        if (topic === "appflexor.ai.agent" || topic === "ai.agent.task") {
                                                            const agentKey = meta.agentKey || ip["s2aAgentKey"] || bo2?.$attrs?.["s2aAgentKey"] || "";
                                                            return agentKey ? (
                                                                <div>
                                                                    <span className="proc-ai-chip">
                                                                        <i className="fa-solid fa-robot me-1" />
                                                                        {metaTitle || agentKey}
                                                                    </span>
                                                                    {metaDesc && <div className="proc-svc-chip-desc">{metaDesc}</div>}
                                                                </div>
                                                            ) : <span className="proc-elem-type">AI Agent</span>;
                                                        }
                                                        // App Service — new & legacy topics
                                                        if (isAppServiceTopic(topic)) {
                                                            const svcKey = meta.service || ip["s2aAppServiceKey"] || bo2?.$attrs?.["s2aAppServiceKey"] ||
                                                                getAppServiceKeyFromTopic(topic) || "";
                                                            return (
                                                                <div>
                                                                    <span className="proc-app-svc-chip">
                                                                        <i className="fa-solid fa-server me-1" />
                                                                        {metaTitle || svcKey || topic}
                                                                    </span>
                                                                    {metaDesc && <div className="proc-svc-chip-desc">{metaDesc}</div>}
                                                                </div>
                                                            );
                                                        }
                                                        // AppFlexor Connector — new & legacy
                                                        if (topic === "appflexor.connector" || topic === "kafka.connector") {
                                                            const connTopic = meta["connector.topic"] || ip["kafka.topic"] || "";
                                                            return (
                                                                <div>
                                                                    <span className="proc-kafka-chip">
                                                                        <i className="fa-solid fa-plug me-1" />
                                                                        {metaTitle || connTopic || "appflexor.connector"}
                                                                    </span>
                                                                    {metaDesc && <div className="proc-svc-chip-desc">{metaDesc}</div>}
                                                                </div>
                                                            );
                                                        }
                                                        return <span className="proc-elem-type">{elem.type.replace("bpmn:", "")}</span>;
                                                    })()}
                                                </td>
                                            )}
                                            <td>
                                                {isUserTasks ? (
                                                    <div className="d-flex gap-1 min-w-50">
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm proc-elem-edit-btn no-wrap"
                                                            title="Assign User/Group"
                                                            aria-label="Assign user or group"
                                                            onClick={() => openPropModal("userTasks", elem, "assignee")}>
                                                            <i className="fa-solid fa-user-pen" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm proc-elem-edit-btn no-wrap"
                                                            title="Configure Form"
                                                            aria-label="Configure form"
                                                            onClick={() => openPropModal("userTasks", elem, "form")}>
                                                            <i className="fa-solid fa-file-lines" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-danger btn-sm proc-elem-edit-btn no-wrap"
                                                            title="Clear assignment and form configuration"
                                                            aria-label="Clear assignment and form configuration"
                                                            onClick={() => clearTaskConfiguration(elem)}>
                                                            <i className="fa-solid fa-eraser" />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="d-flex gap-1 min-w-30">
                                                        {activeElemTab === "serviceTasks" ? (
                                                            <button
                                                                type="button"
                                                                disabled
                                                                className="btn btn-outline-secondary btn-sm proc-elem-edit-btn no-wrap"
                                                                title="Camunda 8 service task properties are optional"
                                                                aria-label="Service task property editor disabled">
                                                                <i className="fa-solid fa-file-lines" />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-secondary btn-sm proc-elem-edit-btn no-wrap"
                                                                title="Configure"
                                                                aria-label={`Configure ${elemDisplayName(elem)}`}
                                                                onClick={() => openPropModal(activeElemTab, elem)}>
                                                                <i className="fa-solid fa-file-lines" />
                                                            </button>
                                                        )}
                                                        {activeElemTab === "serviceTasks" && !missingConfiguration.length && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm proc-elem-edit-btn no-wrap"
                                                                title="Clear service task configuration"
                                                                aria-label="Clear service task configuration"
                                                                onClick={() => clearTaskConfiguration(elem)}>
                                                                <i className="fa-solid fa-eraser" />
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        );
    }

    /* ═══════════════════════════════════════════════════════════════════
       Render
    ═══════════════════════════════════════════════════════════════════ */
    const configurationIssues = getMissingTaskConfigurations();

    return (
        <>
            {/* ── Main deploy modal ── */}
            <Modal
                className="process-theme-modal"
                show={show}
                onHide={() => {}}
                backdrop="static"
                keyboard={true}
                animation={true}
                size="lg"
                fullscreen={toggleModalWindow === "maximize"}>

                <Modal.Header className="d-flex align-items-center justify-content-between">
                    <Modal.Title className="d-flex align-items-center gap-2">
                        Process Deployment - C8
                        <span className="badge bg-secondary-subtle text-secondary-emphasis">{appContext?.tenantSubscription?.process_engine || "CAMUNDA_EIGHT"}</span>
                    </Modal.Title>
                    {statusMsg && (
                        <span className={`proc-status-msg proc-status-msg--${statusMsg.type}`}>
                            <i className={`fa-solid ${statusMsg.type === "error" ? "fa-circle-xmark" : "fa-circle-check"} me-1`} />
                            {statusMsg.text}
                        </span>
                    )}
                    <div className="d-flex gap-2">
                        {toggleModalWindow !== "maximize" && (
                            <div className="pointer" title="Maximize window"
                                onClick={() => setToggleModalWindow("maximize")}>
                                <i className="fa-regular fa-window-maximize fs-5" />
                            </div>
                        )}
                        {toggleModalWindow !== "restore" && (
                            <div className="pointer" title="Restore window"
                                onClick={() => setToggleModalWindow("restore")}>
                                <i className="fa-regular fa-window-restore fs-5" />
                            </div>
                        )}
                        <div className="pointer" onClick={handleCloseClick}>
                            <i className="fa-solid fa-xmark fs-5" />
                        </div>
                    </div>
                </Modal.Header>

                <Modal.Body className="p-0">
                    {toggleBpmnViewer === "restore" ? (
                        /* Restore layout */
                        <div className="proc-modal-restore-layout">
                            {/* Left — metadata form */}
                            <div className="proc-form-col">
                                <div className="proc-form-inner">
                                    {/* Primary process selector */}
                                    <div className="mb-3">
                                        <label className="fw-bold form-label">
                                            Primary Process <span className="text-danger">*</span>
                                            <span className="ai-tooltip ms-1" title="Select which process starts when this workflow is triggered.">
                                                <i className="fa-solid fa-circle-info" />
                                            </span>
                                        </label>
                                        <select
                                            className="form-control"
                                            name="title"
                                            value={selectedItem.title}
                                            onChange={e =>
                                                handleProcessSelected(
                                                    processes.find(p => p.name === e.target.value),
                                                )
                                            }>
                                            {processes.map((p, i) => (
                                                <option key={i} value={p.name}>{p.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Def key */}
                                    <div className="mb-3">
                                        <label className="fw-bold form-label">
                                            Primary Process Def Key <span className="text-danger">*</span>
                                            <span className="ai-tooltip ms-1" title="Used to start this process via API.">
                                                <i className="fa-solid fa-circle-info" />
                                            </span>
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            name="process_def_key"
                                            value={selectedItem.process_def_key}
                                            onChange={handleChange}
                                            readOnly
                                        />
                                    </div>

                                    {/* BPMN file */}
                                    <div className="mb-3">
                                        <label className="fw-bold form-label">
                                            Upload BPMN File <span className="text-danger">*</span>
                                            <span className="ai-tooltip ms-1" title="Upload a new file to replace the existing one.">
                                                <i className="fa-solid fa-circle-info" />
                                            </span>
                                        </label>
                                        {(!selectedItem.process_file || fileStatus === "deleted") ? (
                                            <input
                                                type="file"
                                                className="form-control"
                                                accept=".bpmn"
                                                onClick={e => { e.target.value = null; }}
                                                onChange={handleFileUpload}
                                            />
                                        ) : (
                                            <div className={`form-control d-flex align-items-center justify-content-between ${fileStatus === "deleted" ? "deleted-text" : ""}`}>
                                                <span>{selectedItem.process_file}</span>
                                                <i
                                                    className="text-danger fa-solid fa-trash pointer ms-2"
                                                    title="Delete file"
                                                    onClick={handleDeleteFileClick}
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {/* Deployment status card */}
                                    {formStatus === STATUS.update && (
                                        <div className="proc-deploy-card">
                                            <div className="proc-deploy-card-label">
                                                <i className={`fa-solid ${selectedItem.version ? "fa-circle-check proc-deploy-icon--ok" : "fa-circle-xmark proc-deploy-icon--none"} me-1`} />
                                                {selectedItem.version ? "Deployed" : "Not yet deployed"}
                                            </div>
                                            {selectedItem.version && (
                                                <div className="proc-deploy-card-meta">
                                                    <span className="proc-deploy-version">v{selectedItem.version}</span>
                                                    {selectedItem.process_id && (
                                                        <span className="proc-deploy-pid" title="Process definition ID">
                                                            {selectedItem.process_id}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Pending-deploy banner */}
                                {deployPending && formStatus === STATUS.update && configurationIssues.length === 0 && (
                                    <div className="proc-deploy-pending-banner">
                                        <i className="fa-solid fa-triangle-exclamation me-2" />
                                        Changes saved — deploy to apply to the process engine
                                    </div>
                                )}
                                {configurationIssues.length > 0 && (
                                    <div className="proc-task-config-warning" role="alert">
                                        <i className="fa-solid fa-circle-exclamation me-2" />
                                        Draft saving is allowed. Configure {configurationIssues.length} highlighted task{configurationIssues.length === 1 ? "" : "s"} before deployment.
                                    </div>
                                )}

                                {/* Footer */}
                                <div className="proc-form-footer">
                                    <button
                                        className="btn button-theme btn-sm"
                                        onClick={() => saveData(selectedItem)}
                                        disabled={saveIsDisabled}
                                        title={saveIsDisabled ? "Select a process and BPMN file before saving" : "Save as draft, even with incomplete task configuration"}>
                                        <i className="fa-solid fa-floppy-disk pe-1" />
                                        Save Draft
                                    </button>
                                    {formStatus === STATUS.update && (
                                        <button
                                            className={`btn button-theme btn-sm ${deployPending ? "proc-deploy-btn--pulse" : ""}`}
                                            onClick={() => deployProcess(selectedItem)}
                                            disabled={!deployPending || deploying || configurationIssues.length > 0}
                                            title={configurationIssues.length ? "Complete all highlighted task configurations before deployment" : "Deploy to process engine"}>
                                            {deploying
                                                ? <><i className="fa-solid fa-spinner fa-spin pe-1" />Deploying…</>
                                                : <><i className="fa-solid fa-rocket pe-1" />Deploy Process</>}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Right — viewer + element tabs */}
                            <div className="proc-viewer-col">
                                {renderViewerPanel("restore")}
                                {renderElemTabs()}
                            </div>
                        </div>
                    ) : (
                        /* Maximize layout — diagram only */
                        <div className="proc-modal-max-layout">
                            {renderViewerPanel("maximize")}
                        </div>
                    )}
                </Modal.Body>
            </Modal>

            {/* ── Property editor modal ── */}
            <PropertyEditorModal
                propModal={propModal}
                propForm={propForm}
                propLoading={propLoading}
                refDataLoaded={refDataLoaded}
                groups={groups}
                users={users}
                formList={formList}
                aiAgents={aiAgents}
                aiAgentTasks={aiAgentTasks}
                aiTasksLoading={aiTasksLoading}
                onClose={() => setPropModal(null)}
                onFormChange={setPropForm}
                onSave={savePropChanges}
                onAgentChange={loadAiTasksForAgent}
                onRefreshReferenceData={() => loadRefData(true)}
                isCamunda8
            />

            {/* ── Discard confirm ── */}
            <Modal
                show={Boolean(clearConfirmTask)}
                onHide={() => setClearConfirmTask(null)}
                backdrop="static"
                centered
                size="sm"
                className="proc-clear-confirm-modal"
                backdropClassName="proc-clear-confirm-backdrop"
                style={{ zIndex: 2000 }}>
                <Modal.Header closeButton>
                    <Modal.Title id="clear-task-config-title" className="d-flex align-items-center gap-2 fs-6">
                        <span className="d-inline-flex align-items-center justify-content-center rounded-circle bg-danger-subtle text-danger" style={{ width: 36, height: 36 }}><i className="fa-solid fa-eraser" /></span>
                        Clear task configuration?
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <p className="mb-2">This will clear all configuration from <strong>{clearConfirmTask?.businessObject?.name || clearConfirmTask?.id}</strong>.</p>
                    <p className="mb-0 small text-muted">Deployment will remain unavailable until the task is configured again and the draft is saved.</p>
                </Modal.Body>
                <Modal.Footer>
                    <button type="button" autoFocus onClick={() => setClearConfirmTask(null)} className="btn btn-outline-secondary btn-sm rounded-pill px-3">Cancel</button>
                    <button type="button" onClick={confirmClearTaskConfiguration} className="btn btn-danger btn-sm rounded-pill px-3"><i className="fa-solid fa-eraser me-2" />Clear configuration</button>
                </Modal.Footer>
            </Modal>

            <Modal
                show={showDiscardModal}
                onHide={() => setShowDiscardModal(false)}
                backdrop="static"
                className="s2a-modal"
                size="md"
                style={{ zIndex: 1070 }}>
                <Modal.Header>
                    <Modal.Title className="modal-title">Confirm Discard</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    There are unsaved changes. Are you sure you want to discard them?
                </Modal.Body>
                <Modal.Footer>
                    <button className="btn button-theme btn-sm m-0 me-2"
                        onClick={() => setShowDiscardModal(false)}>
                        <i className="fa-solid fa-xmark pe-1" />No
                    </button>
                    <button className="btn button-theme btn-sm me-2 m-0"
                        onClick={handleDiscardConfirm}>
                        <i className="fa-solid fa-floppy-disk pe-1" />Yes
                    </button>
                </Modal.Footer>
            </Modal>
        </>
    );
}
