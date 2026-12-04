import axios from "axios";
import React, { useContext, useEffect, useState } from "react";
import ReactBpmn from "react-bpmn";
import { AppContext } from "../../../AppContext";
import { API_URL, FILE_URL } from "../../Config";
import { ErrorBoundary } from "../../utils/ErrorBoundry";
import ModalBox from "../../components/Modal/Modal";
import ModuleFormViewer from "../../components/ModuleFormViewer/ModuleFormViewer";
import { toastEmitter } from "../../components/Toastify/Toastify";
import { updateDeleteConfig } from "../../utils/utils";
import Loading from "../../components/Loading/loading";
import ProcessMap from "./process-map/ProcessMap";
import ProcessMonitor from "../process-monitor/ProcessMonitor";
import Processes from "./processes/Processes";
import ProcessSimulator from "../process-simulator/ProcessSimulator";
import ProcessWorkspaceC8 from "./ProcessWorkspaceC8";
import "./process-config.css";

/* ── colour palette (deterministic by index) ────────────────────────────── */
const PALETTE = [
    "#4f46e5", "#16a34a", "#9333ea", "#ea580c",
    "#0891b2", "#d97706", "#dc2626", "#7c3aed",
    "#0f766e", "#be185d",
];
const getColor = i => PALETTE[i % PALETTE.length];
const NOT_CONFIGURED_AREA = {
    id: "__not_configured__",
    key: "not-configured",
    title: "Not Configured",
    description: "Deployed processes that have not been configured yet.",
    isDummy: true,
};

/* ── match helpers ──────────────────────────────────────────────────────── */
function matchArea(proc, ba) {
    const v = (proc.business_area || "").toLowerCase().trim();
    return v && (
        v === (ba.key || "").toLowerCase().trim() ||
        v === (ba.id || "").toLowerCase().trim() ||
        v === (ba.title || "").toLowerCase().trim()
    );
}
function matchGB(proc, gb) {
    const v = (proc.process_gov || "").toLowerCase().trim();
    return v && (
        v === (gb.key || "").toLowerCase().trim() ||
        v === (gb.id || "").toLowerCase().trim() ||
        v === (gb.title || "").toLowerCase().trim()
    );
}

function matchTP(proc, tp) {
    const v = (proc.process_key || "").toLowerCase().trim();
    return v && (
        v === (tp.process_def_key || "").toLowerCase().trim()
    );
}

function matchPC(proc, pc) {
    const v = (proc.category || "").toLowerCase().trim();
    return v && (
        v === (pc.key || "").toLowerCase().trim() ||
        v === (pc.id || "").toLowerCase().trim() ||
        v === (pc.title || "").toLowerCase().trim()
    );
}

function getGBForProcess(proc, governingBodies) {
    return governingBodies.find(gb => matchGB(proc, gb));
}
function getPCForProcess(proc, processCategories) {
    return processCategories.find(pc => matchPC(proc, pc));
}

function getTPForProcess(proc, tenantProcs) {
    return tenantProcs.find(tp => matchTP(proc, tp));
}
/* ── initial form states ────────────────────────────────────────────────── */
const BA_INIT = { id: "", title: "", key: "", description: "" };
const GB_INIT = { id: "", title: "", key: "" };
const PC_INIT = { id: "", title: "", key: "" };
const PROC_INIT = {
    id: "", title: "", process_key: "",
    category: "", business_area: "",
    process_gov: "",
    is_active: "YES", allow_draft: "YES",
};
const APPFLEXOR_LOGO_URL = `${import.meta.env.BASE_URL}theme/images/appflexor-logo.png`;
const WORKSPACE_TABS = [
    { key: "deploy", label: "Deploy", icon: "fa-rocket" },
    { key: "configure", label: "Govern", icon: "fa-gears" },
    { key: "monitor", label: "Monitor", icon: "fa-chart-line" },
];

/* ── full-screen overlay for ProcessMap / Monitor / Deploy ──────────────── */
function FullScreenDialog({ title, icon, onClose, children }) {
    return (
        <div className="orch-fullscreen-overlay">
            <div className="orch-fullscreen-bar">
                <div className="d-flex align-items-center gap-2">
                    <i className={`fa-solid ${icon}`} aria-hidden="true" />
                    <span className="orch-fullscreen-title">{title}</span>
                </div>
                <button
                    type="button"
                    className="orch-fullscreen-close"
                    onClick={onClose}
                    aria-label="Close">
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                    Close
                </button>
            </div>
            <div className="orch-fullscreen-body">
                {children}
            </div>
        </div>
    );
}

function ProcessWorkspaceDialog({ activeTab, process, onClose, onTabChange, children }) {
    const title = process?.title || "Process Workspace";
    const processKey = process?.processKey || "";
    return (
        <div className="orch-fullscreen-overlay orch-workspace-overlay">
            <div className="orch-workspace-header">
                <div className="orch-workspace-title-wrap">
                    <span className="orch-workspace-icon">
                        <img src={APPFLEXOR_LOGO_URL} alt="AppFlexor" />
                    </span>
                    <div className="min-w-0">
                        <div className="orch-workspace-title">{title}</div>
                        <div className="orch-workspace-subtitle">
                            {processKey ? `Process key: ${processKey}` : "Deploy, Govern, and Monitor Processes"}
                        </div>
                    </div>
                </div>
                {/* <div className="orch-workspace-tabs" role="tablist" aria-label="Process workspace sections">
                    {WORKSPACE_TABS.map(tab => (
                        <>
                        <div key={tab.key} className="orch-workspace-tab">
                            <i className={`fa-solid ${tab.icon}`} aria-hidden="true" />{tab.label}
                            </div>
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === tab.key}
                            className={`orch-workspace-tab ${activeTab === tab.key ? "active" : ""}`}
                            onClick={() => onTabChange(tab.key)}>
                            <i className={`fa-solid ${tab.icon}`} aria-hidden="true" />
                            {tab.label}
                        </button>
                        </>
                    ))}
                </div> */}
                <button
                    type="button"
                    className="orch-fullscreen-close"
                    onClick={onClose}
                    aria-label="Close workspace">
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                    Close
                </button>
            </div>
            <div className="orch-workspace-body">
                {children}
            </div>
        </div>
    );
}

function MediumDialog({ title, icon, onClose, children }) {
    return (
        <div className="orch-dialog-overlay">
            <div className="orch-dialog-box">
                <div className="orch-dialog-header d-flex align-items-center justify-content-between">
                    <div className="d-flex align-items-center gap-2">
                        <i className={`fa-solid ${icon}`} aria-hidden="true" />
                        <span className="orch-dialog-title">{title}</span>
                    </div>
                    <button
                        type="button"
                        className="orch-dialog-close"
                        onClick={onClose}
                        aria-label="Close"
                    >
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                </div>
                <div className="orch-dialog-body">
                    {children}
                </div>
            </div>
        </div>
    );
}


/* ════════════════════════════════════════════════════════════════════════ */
function ProcessWorkspace() {
    const appContext = useContext(AppContext);

    const subscription = appContext?.tenantSubscription || {};
    const processEngineType = subscription.process_engine_type || subscription.process_engine;
    if (processEngineType === "CAMUNDA_EIGHT") {
        return <ProcessWorkspaceC8 />;
    }

    return <ProcessWorkspaceC7 />;
}

function ProcessWorkspaceC7() {
    const appContext = useContext(AppContext);

    /* ── data ───────────────────────────────────────────────────────────── */
    const [businessAreas, setBusinessAreas] = useState([]);
    const [governingBodies, setGoverningBodies] = useState([]);
    const [processCategories, setProcessCategories] = useState([]);
    const [processes, setProcesses] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    /* ── left-panel UI ──────────────────────────────────────────────────── */
    const [searchTerm, setSearchTerm] = useState("");
    const [expandedAreas, setExpandedAreas] = useState(new Set());

    /* ── full-screen dialog visibility ─────────────────────────────────── */
    const [showProcessMap, setShowProcessMap] = useState(false);
    const [showMonitor, setShowMonitor] = useState(false);
    const [showDeploy, setShowDeploy] = useState(false);
    const [showSimulator, setShowSimulator] = useState(false);
    const [showBPMN, setShowBPMN] = useState(false);
    const [urlBPMN, setUrlBPMN] = useState("");
    const [workspace, setWorkspace] = useState({
        show: false,
        activeTab: "deploy",
        process: null,
    });
    const [focusedConfigProcess, setFocusedConfigProcess] = useState(null);
    const [focusedMonitorProcess, setFocusedMonitorProcess] = useState(null);

    function getWorkspaceProcess(proc) {
        if (!proc) return null;
        const tenantProcess = proc.tenantProcess || getTPForProcess(proc, tenantProcs);
        const processKey = proc.process_key || tenantProcess?.process_def_key || "";
        return {
            ...proc,
            processKey,
            title: proc.title || tenantProcess?.title || tenantProcess?.name || processKey || "Untitled process",
            configId: proc.isUnconfigured ? "" : proc.id,
            deployId: tenantProcess?.id || "",
            tenantProcess,
        };
    }

    function getWorkspaceProcessFromTenantProcess(item, fallback = null) {
        return {
            ...(fallback || {}),
            processKey: item.process_def_key || fallback?.processKey || "",
            title: item.title || fallback?.title || item.process_def_key || "Untitled process",
            deployId: item.id || fallback?.deployId || "",
            tenantProcess: item,
        };
    }

    function openProcessConfigDialog(proc) {
        setFocusedConfigProcess(getWorkspaceProcess(proc));
        setFocusedMonitorProcess(null);
        setShowBPMN(false);
    }

    function openTenantProcessConfigDialog(item, fallback = null) {
        setFocusedConfigProcess(getWorkspaceProcessFromTenantProcess(item, fallback));
        setFocusedMonitorProcess(null);
        setShowBPMN(false);
    }

    function openProcessMonitorDialog(proc) {
        setFocusedMonitorProcess(getWorkspaceProcess(proc));
        setFocusedConfigProcess(null);
        setShowBPMN(false);
    }

    function openTenantProcessMonitorDialog(item, fallback = null) {
        setFocusedMonitorProcess(getWorkspaceProcessFromTenantProcess(item, fallback));
        setFocusedConfigProcess(null);
        setShowBPMN(false);
    }

    function openProcessWorkspace(activeTab = "deploy", proc = null) {
        setWorkspace({
            show: true,
            activeTab,
            process: getWorkspaceProcess(proc),
        });
        setShowProcessMap(false);
        setShowDeploy(false);
        setShowMonitor(false);
        setShowSimulator(false);
        setShowBPMN(false);
        setFocusedConfigProcess(null);
        setFocusedMonitorProcess(null);
    }

    /* ── Business Area modal ────────────────────────────────────────────── */
    const [baModal, setBAModal] = useState(false);
    const [selectedBA, setSelectedBA] = useState(BA_INIT);
    const [baDeleteCfg, setBADeleteCfg] = useState({ show: false, item: {} });

    /* ── Governing Body modal ───────────────────────────────────────────── */
    const [gbModal, setGBModal] = useState(false);
    const [selectedGB, setSelectedGB] = useState(GB_INIT);
    const [gbDeleteCfg, setGBDeleteCfg] = useState({ show: false, item: {} });

    /* ── Process Category modal ───────────────────────────────────────────── */
    const [pcModal, setPCModal] = useState(false);
    const [selectedPC, setSelectedPC] = useState(PC_INIT);
    const [pcDeleteCfg, setPCDeleteCfg] = useState({ show: false, item: {} });

    /* ── Process (quick-edit) modal ─────────────────────────────────────── */
    const [procModal, setProcModal] = useState(false);
    const [selectedProc, setSelectedProc] = useState(PROC_INIT);
    const [procDeleteCfg, setProcDeleteCfg] = useState({ show: false, item: {} });
    const [tenantProcs, setTenantProcs] = useState([]);
    const [bpmnTitle, setBpmnTitle] = useState("");

    useEffect(() => {
        window.scrollTo(0, 0);
        getData();
    }, []);

    /* ── fetch everything in one batch ──────────────────────────────────── */
    function getData() {
        setIsLoading(true);
        axios
            .post(`${API_URL}?service.key=masterKey.tenantData`, {
                dataKeys: [
                    { serviceParams: "", dataKey: "processMap", serviceKey: "process.map", mode: "formData" },
                    { serviceParams: "", dataKey: "processBusinessArea", serviceKey: "process.business.area", mode: "formData" },
                    { serviceParams: "", dataKey: "processCategory", serviceKey: "process.category", mode: "formData" },
                    { serviceParams: "", dataKey: "processGov", serviceKey: "process.gov", mode: "formData" },
                    { serviceParams: "", dataKey: "tenantProcess", serviceKey: "sys.tenant.process", mode: "formData" },
                ],
            })
            .then(res => {
                if (res.data.C_STATUS === "SUCCESS") {
                    const d = res.data.C_DATA;
                    const areas = d.processBusinessArea || [];
                    setBusinessAreas(areas);
                    setGoverningBodies(d.processGov || []);
                    setProcesses(d.processMap || []);
                    setProcessCategories(d.processCategory || []);
                    setTenantProcs(d.tenantProcess || []);
                    setExpandedAreas(new Set());
                }
            })
            .catch(console.error)
            .finally(() => setIsLoading(false));
    }

    /* ── collapse / expand ──────────────────────────────────────────────── */
    function toggleArea(baId) {
        setExpandedAreas(prev => {
            const n = new Set(prev);
            n.has(baId) ? n.delete(baId) : n.add(baId);
            return n;
        });
    }

    /* ── derived data ───────────────────────────────────────────────────── */
    const q = searchTerm.toLowerCase().trim();
    const hasSearch = q.length > 0;
    const configuredProcessKeys = new Set(processes.map(item => String(item.process_key || "").toLowerCase().trim()).filter(Boolean));
    const unconfiguredProcesses = tenantProcs
        .filter(item => !configuredProcessKeys.has(String(item.process_def_key || "").toLowerCase().trim()))
        .map(item => ({
            ...item,
            id: `unconfigured-${item.id || item.process_def_key}`,
            title: item.title || item.name || item.process_def_key || "Untitled process",
            process_key: item.process_def_key || "",
            business_area: NOT_CONFIGURED_AREA.id,
            tenantProcess: item,
            isUnconfigured: true,
        }));
    const displayedBusinessAreas = unconfiguredProcesses.length
        ? [...businessAreas, NOT_CONFIGURED_AREA]
        : businessAreas;

    const processGroups = displayedBusinessAreas
        .map((ba, idx) => {
            const areaTitle = (ba.title || "").toLowerCase();
            const areaKey = (ba.key || "").toLowerCase();
            const areaMatches = hasSearch && (areaTitle.includes(q) || areaKey.includes(q));

            const allAreaProcs = ba.isDummy ? unconfiguredProcesses : processes.filter(p => matchArea(p, ba));
            const matchedAreaProcs = allAreaProcs.filter(p => {
                const processTitle = (p.title || "").toLowerCase();
                const processKey = (p.process_key || "").toLowerCase();
                return processTitle.includes(q) || processKey.includes(q);
            });

            const shouldShow = !hasSearch || areaMatches || matchedAreaProcs.length > 0;
            const procsToShow = hasSearch
                ? (areaMatches ? allAreaProcs : matchedAreaProcs)
                : allAreaProcs;

            return {
                ba,
                color: getColor(idx),
                idx,
                procs: procsToShow,
                shouldShow,
                isAutoExpanded: hasSearch && (areaMatches || matchedAreaProcs.length > 0),
            };
        })
        .filter(group => group.shouldShow);

    const baCount = ba => processes.filter(p => matchArea(p, ba)).length;
    const gbCount = gb => processes.filter(p => matchGB(p, gb)).length;
    const pcCount = pc => processes.filter(p => matchPC(p, pc)).length;

    /* ── Business Area CRUD ─────────────────────────────────────────────── */
    function openAddBA() { setSelectedBA(BA_INIT); setBAModal(true); }
    function openEditBA(ba) { setSelectedBA(ba); setBAModal(true); }

    function deleteBA(item, isDelete) {
        if (isDelete) {
            axios.post(`${API_URL}?service.key=update.formData`, {
                data: [{ formId: "business_area", entity: "business_area", action: "delete", id: item.id }],
            }).then(res => {
                if (res.data.C_STATUS === "SUCCESS") {
                    setBusinessAreas(prev => prev.filter(a => a.id !== res.data.C_DATA[0].id));
                    updateDeleteConfig(false, {}, setBADeleteCfg);
                    toastEmitter("Business Area deleted", true);
                }
            }).catch(console.error);
        } else {
            updateDeleteConfig(true, item, setBADeleteCfg);
        }
    }

    function saveBA() {
        const isNew = !selectedBA.id || selectedBA.id === "new";
        axios.post(`${API_URL}?service.key=update.formData`, {
            data: [{
                formId: "business_area", entity: "business_area", action: "update",
                id: isNew ? "new" : selectedBA.id, formData: selectedBA
            }],
        }).then(res => {
            if (res.data.C_STATUS === "SUCCESS") {
                const saved = res.data.C_DATA[0].formData;
                if (isNew) {
                    setBusinessAreas(prev => [...prev, { ...selectedBA, id: saved.id }]);
                    toastEmitter("Business Area added", true);
                } else {
                    setBusinessAreas(prev => prev.map(a => a.id === selectedBA.id ? { ...selectedBA } : a));
                    toastEmitter("Business Area updated", true);
                }
                setBAModal(false);
            }
        }).catch(console.error);
    }

    /* ── Governing Body CRUD ────────────────────────────────────────────── */
    function openAddGB() { setSelectedGB(GB_INIT); setGBModal(true); }
    function openEditGB(gb) { setSelectedGB(gb); setGBModal(true); }

    function deleteGB(item, isDelete) {
        if (isDelete) {
            axios.post(`${API_URL}?service.key=update.formData`, {
                data: [{ formId: "process_gov", entity: "process_gov", action: "delete", id: item.id }],
            }).then(res => {
                if (res.data.C_STATUS === "SUCCESS") {
                    setGoverningBodies(prev => prev.filter(g => g.id !== res.data.C_DATA[0].id));
                    updateDeleteConfig(false, {}, setGBDeleteCfg);
                    toastEmitter("Governing Body deleted", true);
                }
            }).catch(console.error);
        } else {
            updateDeleteConfig(true, item, setGBDeleteCfg);
        }
    }

    function saveGB() {
        const isNew = !selectedGB.id || selectedGB.id === "new";
        axios.post(`${API_URL}?service.key=update.formData`, {
            data: [{
                formId: "process_gov", entity: "process_gov", action: "update",
                id: isNew ? "new" : selectedGB.id, formData: selectedGB
            }],
        }).then(res => {
            if (res.data.C_STATUS === "SUCCESS") {
                const saved = res.data.C_DATA[0].formData;
                if (isNew) {
                    setGoverningBodies(prev => [...prev, { ...selectedGB, id: saved.id }]);
                    toastEmitter("Governing Body added", true);
                } else {
                    setGoverningBodies(prev => prev.map(g => g.id === selectedGB.id ? { ...selectedGB } : g));
                    toastEmitter("Governing Body updated", true);
                }
                setGBModal(false);
            }
        }).catch(console.error);
    }
    /* ── Category CRUD ────────────────────────────────────────────── */
    function openAddPC() { setSelectedPC(PC_INIT); setPCModal(true); }
    function openEditPC(category) { setSelectedPC(category); setPCModal(true); }

    function deletePC(item, isDelete) {
        if (isDelete) {
            axios.post(`${API_URL}?service.key=update.formData`, {
                data: [{ formId: "process_category", entity: "process_category", action: "delete", id: item.id }],
            }).then(res => {
                if (res.data.C_STATUS === "SUCCESS") {
                    setProcessCategories(prev => prev.filter(c => c.id !== res.data.C_DATA[0].id));
                    updateDeleteConfig(false, {}, setPCDeleteCfg);
                    toastEmitter("Category deleted", true);
                }
            }).catch(console.error);
        } else {
            updateDeleteConfig(true, item, setPCDeleteCfg);
        }
    }

    function savePC() {
        const isNew = !selectedPC.id || selectedPC.id === "new";
        axios.post(`${API_URL}?service.key=update.formData`, {
            data: [{
                formId: "process_category", entity: "process_category", action: "update",
                id: isNew ? "new" : selectedPC.id, formData: selectedPC
            }],
        }).then(res => {
            if (res.data.C_STATUS === "SUCCESS") {
                const saved = res.data.C_DATA[0].formData;
                if (isNew) {
                    setProcessCategories(prev => [...prev, { ...selectedPC, id: saved.id }]);
                    toastEmitter("Category added", true);
                } else {
                    setProcessCategories(prev => prev.map(c => c.id === selectedPC.id ? { ...selectedPC } : c));
                    toastEmitter("Category updated", true);
                }
                setPCModal(false);
            }
        }).catch(console.error);
    }
    /* ── Process quick-edit CRUD ────────────────────────────────────────── */
    function openEditProc(proc) {
        setSelectedProc({ ...proc });
        setProcModal(true);
    }

    function deleteProc(item, isDelete) {
        if (isDelete) {
            axios.post(`${API_URL}?service.key=update.formData`, {
                data: [{ formId: "process_map", entity: "process_map", action: "delete", id: item.id }],
            }).then(res => {
                if (res.data.C_STATUS === "SUCCESS") {
                    setProcesses(prev => prev.filter(p => p.id !== res.data.C_DATA[0].id));
                    updateDeleteConfig(false, {}, setProcDeleteCfg);
                    toastEmitter("Process removed", true);
                }
            }).catch(console.error);
        } else {
            updateDeleteConfig(true, item, setProcDeleteCfg);
        }
    }

    function saveProc() {
        const isNew = !selectedProc.id || selectedProc.id === "new";
        axios.post(`${API_URL}?service.key=update.formData`, {
            data: [{
                formId: "process_map", entity: "process_map", action: "update",
                id: isNew ? "new" : selectedProc.id, formData: selectedProc
            }],
        }).then(res => {
            if (res.data.C_STATUS === "SUCCESS") {
                const saved = res.data.C_DATA[0].formData;
                if (isNew) {
                    setProcesses(prev => [...prev, { ...selectedProc, id: saved.id }]);
                    toastEmitter("Process added", true);
                } else {
                    setProcesses(prev => prev.map(p => p.id === selectedProc.id ? { ...selectedProc } : p));
                    toastEmitter("Process updated", true);
                }
                setProcModal(false);
            }
        }).catch(console.error);
    }

    if (isLoading) return (
        <div id="ProcessConfig" className="process-config container-fluid static-module-bg">
            <Loading />
        </div>
    );

    return (
        <ErrorBoundary>
            {/* ── delete confirmations ─────────────────────────────────── */}
            <ModalBox state={baDeleteCfg} message="Delete this Business Area?" operation={deleteBA} header="Delete Business Area" setState={setBADeleteCfg} modalType="deleteModal" />
            <ModalBox state={gbDeleteCfg} message="Delete this Governing Body?" operation={deleteGB} header="Delete Governing Body" setState={setGBDeleteCfg} modalType="deleteModal" />
            <ModalBox state={pcDeleteCfg} message="Delete this Process Category?" operation={deletePC} header="Delete Process Category" setState={setPCDeleteCfg} modalType="deleteModal" />
            <ModalBox state={procDeleteCfg} message="Remove this process?" operation={deleteProc} header="Remove Process" setState={setProcDeleteCfg} modalType="deleteModal" />

            {/* ══════════ FULL-SCREEN DIALOGS (conditionally mounted) ════ */}

            {workspace.show && (
                <ProcessWorkspaceDialog
                    activeTab={workspace.activeTab}
                    process={workspace.process}
                    onTabChange={activeTab => setWorkspace(prev => ({ ...prev, activeTab }))}
                    onClose={() => { setWorkspace(prev => ({ ...prev, show: false })); getData(); }}>
                    {workspace.activeTab === "deploy" && (
                        <Processes
                            activeTab="PROCESSES"
                            embedded
                            initialProcessKey={workspace.process?.processKey || ""}
                            onOpenConfigure={item => openTenantProcessConfigDialog(item, workspace.process)}
                            onOpenMonitor={item => openTenantProcessMonitorDialog(item, workspace.process)}
                        />
                    )}
                    {workspace.activeTab === "configure" && (
                        <ProcessMap
                            activeTab="PROCESS_MAP"
                            embedded
                            initialProcessKey={workspace.process?.processKey || ""}
                            autoOpenInitial={Boolean(workspace.process?.processKey)}
                        />
                    )}
                    {workspace.activeTab === "monitor" && (
                        <ProcessMonitor
                            activeTab="PROCESS_MONITOR"
                            embedded
                            initialProcessKey={workspace.process?.processKey || ""}
                        />
                    )}
                </ProcessWorkspaceDialog>
            )}

            {focusedConfigProcess && (
                <ProcessMap
                    activeTab="PROCESS_MAP"
                    initialProcessKey={focusedConfigProcess.processKey || ""}
                    autoOpenInitial
                    dialogOnly
                    onDialogClose={() => setFocusedConfigProcess(null)}
                />
            )}

            {focusedMonitorProcess && (
                <FullScreenDialog
                    title={`Monitor: ${focusedMonitorProcess.title || focusedMonitorProcess.processKey || "Process"}`}
                    icon="fa-chart-line"
                    onClose={() => setFocusedMonitorProcess(null)}>
                    <ProcessMonitor
                        activeTab="PROCESS_MONITOR"
                        initialProcessKey={focusedMonitorProcess.processKey || ""}
                        onDefinitionClose={() => setFocusedMonitorProcess(null)}
                    />
                </FullScreenDialog>
            )}

            {showProcessMap && (
                <FullScreenDialog
                    title="Orchestrate > Govern Processes"
                    icon="fa-diagram-project"
                    onClose={() => { setShowProcessMap(false); getData(); }}>
                    <ProcessMap activeTab="PROCESS_MAP" />
                </FullScreenDialog>
            )}

            {showMonitor && (
                <FullScreenDialog
                    title="Orchestrate > Monitor Processes"
                    icon="fa-chart-line"
                    onClose={() => setShowMonitor(false)}>
                    <ProcessMonitor activeTab="PROCESS_MONITOR" />
                </FullScreenDialog>
            )}

            {showBPMN && (
                <FullScreenDialog
                    title={`BPMN Diagram: ${bpmnTitle}`}
                    icon="fa-diagram-project"
                    onClose={() => { setShowBPMN(false); setUrlBPMN(""); }}
                >
                    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                        <ReactBpmn
                            url={urlBPMN + "?a=" + new Date().getMilliseconds()}
                        // style={{ flex: 1, width: "100%" }}
                        />
                    </div>
                </FullScreenDialog>
            )}


            {showDeploy && (
                <FullScreenDialog
                    title="Orchestrate > Deploy Processes"
                    icon="fa-rocket"
                    onClose={() => setShowDeploy(false)}>
                    <Processes activeTab="PROCESSES" />
                </FullScreenDialog>
            )}

            {showSimulator && (
                <FullScreenDialog
                    title="Process Simulator"
                    icon="fa-circle-play"
                    onClose={() => setShowSimulator(false)}>
                    <ProcessSimulator />
                </FullScreenDialog>
            )}

            {/* ══════════ MAIN PAGE ═══════════════════════════════════════ */}
            <div id="ProcessConfig" className="process-config container-fluid static-module-bg">

                {/* ── page header ──────────────────────────────────────── */}
                <div className="row mb-3">
                    <div className="col-12 datalist-viewer">
                        <div className="s2a-datalist-header">
                            <div className="s2a-dl-title-wrapper">
                                <div className="s2a-dl-title"><span>Orchestrate — Business Processes</span></div>
                                <span>Deploy, Govern and Monitor Business Processes.</span>
                            </div>
                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                {/* <button
                                    type="button"
                                    className="btn button-theme btn-sm d-inline-flex align-items-center gap-2"
                                    onClick={() => setShowSimulator(true)}>
                                    <i className="fa-solid fa-circle-play" aria-hidden="true" />
                                    Simulate
                                </button> */}
                                <button
                                    type="button"
                                    className="group btn button-theme btn-sm d-inline-flex align-items-center gap-2 !border-blue-600 !bg-blue-600 !text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:!border-blue-700 hover:!bg-blue-700 hover:shadow-lg hover:shadow-blue-200/70 active:translate-y-0 active:shadow-sm focus:!ring-2 focus:!ring-blue-300"
                                    onClick={() => openProcessWorkspace("deploy")}>
                                    <i className="fa-solid fa-diagram-project transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                                    Process Workspace
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── split layout ─────────────────────────────────────── */}
                <div className="orch-layout">

                    {/* ════════════ LEFT: process tree ════════════════════ */}
                    <div className="orch-left">
                        <div className="orch-panel">

                            {/* panel header */}
                            <div className="orch-panel-header">
                                <div className="d-flex align-items-start gap-2 flex-1 min-w-0">
                                    <span className="orch-panel-icon">
                                        <i className="fa-solid fa-sitemap" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0">
                                        <div className="orch-panel-title">Process Catalog</div>
                                        <div className="orch-panel-desc">The Process Catalog organizes all processes in respective business areas.</div>
                                    </div>
                                </div>
                                <div className="d-flex flex-column align-items-end gap-1">
                                    <button type="button" className="orch-add-btn" onClick={openAddBA}>
                                        <i className="fa-solid fa-plus" aria-hidden="true" />
                                        Business Area
                                    </button>
                                </div>
                            </div>

                            {/* tree body */}
                            <div className="orch-tree">
                                <div className="orch-tree-header d-flex flex-wrap align-items-center justify-content-between gap-2">
                                    <div className="orch-search p-2">
                                        <i className="fa-solid ms-2 fa-magnifying-glass orch-search-icon" aria-hidden="true" />
                                        <input
                                            type="text"
                                            className="orch-search-input"
                                            placeholder="Search business areas or processes..."
                                            value={searchTerm}
                                            onChange={e => setSearchTerm(e.target.value)}
                                            aria-label="Search business areas or processes"
                                        />
                                        <div>
                                            {searchTerm && (
                                                <button type="button" className="orch-search-clear" onClick={() => setSearchTerm("")} aria-label="Clear search">
                                                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mr-2 flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
                                        <div className="flex min-w-[116px] items-center gap-2 rounded-xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white px-2.5 py-2 shadow-sm" title="Total business areas">
                                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700"><i className="fa-solid fa-layer-group" aria-hidden="true" /></span>
                                            <div className="min-w-0"><strong className="block text-base leading-none text-slate-900">{displayedBusinessAreas.length}</strong><span className="mt-1 block truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">Business Areas</span></div>
                                        </div>
                                        <div className="flex min-w-[104px] items-center gap-2 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white px-2.5 py-2 shadow-sm" title="Total processes">
                                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-100 text-blue-700"><i className="fa-solid fa-diagram-project" aria-hidden="true" /></span>
                                            <div className="min-w-0"><strong className="block text-base leading-none text-slate-900">{processes.length + unconfiguredProcesses.length}</strong><span className="mt-1 block truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">Processes</span></div>
                                        </div>
                                    </div>
                                </div>
                                {processGroups.length === 0 && (
                                    <div className="orch-empty-state">
                                        <i className="fa-solid fa-layer-group" />
                                        <p>No process areas defined yet</p>
                                        <button type="button" className="orch-add-btn" onClick={openAddBA}>
                                            <i className="fa-solid fa-plus" /> Add Business Area
                                        </button>
                                    </div>
                                )}

                                {processGroups.map(({ ba, color, procs, isAutoExpanded }) => {
                                    const isExpanded = hasSearch ? isAutoExpanded : expandedAreas.has(ba.id) && procs.length > 0;
                                    return (
                                        <div key={ba.id} className="orch-tree-group">
                                            {/* group header */}
                                            <div className="orch-tree-group-header orch-list-item">
                                                <button
                                                    type="button"
                                                    className="orch-tree-chevron"
                                                    onClick={() => toggleArea(ba.id)}
                                                    aria-label={isExpanded ? "Collapse" : "Expand"}>
                                                    <i className={`fa-solid ${isExpanded ? "fa-chevron-down" : "fa-chevron-right"}`} aria-hidden="true" />
                                                </button>
                                                <span className="orch-area-icon" style={{ background: `${color}22`, color }}>
                                                    <i className="fa-solid fa-layer-group" aria-hidden="true" />
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="orch-panel-title"><span className="orch-tree-area-name">{ba.title}</span></div>
                                                    <div className="orch-panel-desc"><span className="orch-panel-desc">{ba.description}</span></div>
                                                </div>
                                                <div className="d-flex align-items-center gap-2 flex-shrink-0 ms-auto">
                                                    {!ba.isDummy && <div className="orch-list-actions">
                                                        <button type="button" className="orch-icon-btn" title="Edit" onClick={() => openEditBA(ba)}>
                                                            <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                                                        </button>
                                                        <button type="button" className="orch-icon-btn danger" title="Delete" onClick={() => deleteBA(ba)}>
                                                            <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                                        </button>
                                                    </div>}
                                                    <span className="orch-count-badge" title="Business Area Process Count" style={{ background: `${color}18`, color }}>{procs.length}</span>
                                                </div>
                                                {/* <button
                                                type="button"
                                                className="orch-icon-btn ms-1"
                                                title="Configure processes in this area"
                                                onClick={() => setShowProcessMap(true)}>
                                                <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
                                            </button> */}
                                            </div>

                                            {/* process rows */}
                                            {isExpanded && (
                                                <div className="orch-tree-children">
                                                    {/* {procs.length === 0 && (
                                                    <div className="orch-tree-empty">No processes in this area</div>
                                                )} */}
                                                    {procs.map(proc => {
                                                        const gb = getGBForProcess(proc, governingBodies);
                                                        const pc = getPCForProcess(proc, processCategories);
                                                        const tp = proc.tenantProcess || getTPForProcess(proc, tenantProcs);
                                                        const url = "/file/service/process/"
                                                            + encodeURIComponent(tp?.id)
                                                            + "/"
                                                            + encodeURIComponent(tp?.process_file);
                                                        const gbIdx = gb ? governingBodies.indexOf(gb) : -1;
                                                        const gbColor = gbIdx >= 0 ? getColor(gbIdx + 2) : "#6b7280";
                                                        const pcColor = pc ? getColor(processCategories.indexOf(pc) + 2) : "#6b7280";
                                                        return (
                                                            <div key={proc.id} className="orch-tree-proc-row">
                                                                <span className="orch-proc-indent" aria-hidden="true" />
                                                                <i className="fa-solid fa-diagram-project orch-proc-icon" aria-hidden="true" />
                                                                <a href="#" className="orch-proc-title" title={proc.title} onClick={event => { event.preventDefault(); setUrlBPMN(url); setShowBPMN(true); setBpmnTitle(proc.title); }}>{proc.title} {proc.def_key}</a>
                                                                {proc.isUnconfigured && <span className="orch-gb-badge" style={{ background: "#fef3c7", color: "#b45309", border: "1px solid #fcd34d" }}>Needs configuration</span>}


                                                                {gb && (
                                                                    <span
                                                                        className="orch-gb-badge"
                                                                        style={{ background: `${gbColor}18`, color: gbColor, border: `1px solid ${gbColor}35` }}>
                                                                        {gb.title}
                                                                    </span>
                                                                )}
                                                                {pc && (
                                                                    <span
                                                                        className="orch-gb-badge"
                                                                        style={{ background: `${pcColor}18`, color: pcColor, border: `1px solid ${pcColor}35` }}>
                                                                        {pc.title}
                                                                    </span>
                                                                )}
                                                                <div className="orch-proc-actions">
                                                                    <button type="button" className="orch-icon-btn" title="Deploy process" onClick={() => openProcessWorkspace("deploy", proc)}>
                                                                        <i className="fa-solid fa-rocket" aria-hidden="true" />
                                                                    </button>
                                                                    <button type="button" className="orch-icon-btn" title="Configure process" onClick={() => openProcessConfigDialog(proc)}>
                                                                        <i className="fa-solid fa-gears" aria-hidden="true" />
                                                                    </button>
                                                                    <button type="button" className="orch-icon-btn" title="Monitor process" onClick={() => openProcessMonitorDialog(proc)}>
                                                                        <i className="fa-solid fa-chart-line" aria-hidden="true" />
                                                                    </button>
                                                                </div>
                                                                {/* <div className="orch-proc-actions">
                                                                <button type="button" className="orch-icon-btn" title="Edit" onClick={() => openEditProc(proc)}>
                                                                    <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                                                                </button>
                                                                <button type="button" className="orch-icon-btn danger" title="Remove" onClick={() => deleteProc(proc)}>
                                                                    <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                                                </button>
                                                            </div> */}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* ════════════ RIGHT: side panels ════════════════════ */}
                    <div className="orch-right">

                        {/* ── Business Areas ─────────────────────────── */}
                        {/* <div className="orch-panel mb-3">
                            <div className="orch-panel-header">
                                <div className="d-flex align-items-start gap-2 flex-1">
                                    <span className="orch-panel-icon">
                                        <i className="fa-solid fa-building" aria-hidden="true" />
                                    </span>
                                    <div>
                                        <div className="orch-panel-title">Business Areas</div>
                                        <div className="orch-panel-desc">Business Area defines the business domain of the process.</div>
                                    </div>
                                </div>
                                <button type="button" className="orch-add-btn" onClick={openAddBA}>
                                    <i className="fa-solid fa-plus" aria-hidden="true" />
                                    Add New
                                </button>
                            </div>
                            <div className="orch-list">
                                {businessAreas.length === 0 && (
                                    <div className="orch-list-empty">No business areas yet</div>
                                )}
                                {businessAreas.map((ba, idx) => (
                                    <div key={ba.id} className="orch-list-item">
                                        <span className="orch-area-icon sm" style={{ background: `${getColor(idx)}22`, color: getColor(idx) }}>
                                            <i className="fa-solid fa-layer-group" aria-hidden="true" />
                                        </span>
                                        <span className="orch-list-name">{ba.title}</span>
                                        <span className="orch-count-badge" style={{ background: `${getColor(idx)}18`, color: getColor(idx) }}>{baCount(ba)}</span>
                                        <div className="orch-list-actions">
                                            <button type="button" className="orch-icon-btn" title="Edit" onClick={() => openEditBA(ba)}>
                                                <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                                            </button>
                                            <button type="button" className="orch-icon-btn danger" title="Delete" onClick={() => deleteBA(ba)}>
                                                <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div> */}
                        {/* ── Governing Bodies ───────────────────────── */}
                        <div className="orch-panel mb-3">
                            <div className="orch-panel-header">
                                <div className="d-flex align-items-start gap-2 flex-1">
                                    <span className="orch-panel-icon">
                                        <i className="fa-solid fa-tag" aria-hidden="true" />
                                    </span>
                                    <div>
                                        <div className="orch-panel-title">Process Ownership</div>
                                        <div className="orch-panel-desc">Teams responsible for process implementation in specific business areas.</div>
                                    </div>
                                </div>
                                <button type="button" className="orch-add-btn" onClick={openAddGB}>
                                    <i className="fa-solid fa-plus" aria-hidden="true" />
                                    Add New
                                </button>
                            </div>
                            <div className="orch-list">
                                {governingBodies.length === 0 && (
                                    <div className="orch-list-empty">No governing bodies yet</div>
                                )}
                                {governingBodies.map((gb, idx) => (
                                    <div key={gb.id} className="orch-list-item">
                                        <span className="orch-gb-icon" style={{ color: getColor(idx + 2) }}>
                                            <i className="fa-solid fa-tag" aria-hidden="true" />
                                        </span>
                                        <span className="orch-list-name">{gb.title}</span>
                                        <div className="orch-list-actions">
                                            <button type="button" className="orch-icon-btn" title="Edit" onClick={() => openEditGB(gb)}>
                                                <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                                            </button>
                                            <button type="button" className="orch-icon-btn danger" title="Delete" onClick={() => deleteGB(gb)}>
                                                <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <span className="orch-count-badge">{gbCount(gb)}</span>

                                    </div>
                                ))}
                            </div>
                        </div>
                        {/* ── Process Categories ───────────────────────── */}
                        <div className="orch-panel mb-3">
                            <div className="orch-panel-header">
                                <div className="d-flex align-items-start gap-2 flex-1">
                                    <span className="orch-panel-icon">
                                        <i className="fa-solid fa-tag" aria-hidden="true" />
                                    </span>
                                    <div>
                                        <div className="orch-panel-title">Process Categories</div>
                                        <div className="orch-panel-desc">Category represents the strategic intent behind a process.</div>
                                    </div>
                                </div>
                                <button type="button" className="orch-add-btn" onClick={openAddPC}>
                                    <i className="fa-solid fa-plus" aria-hidden="true" />
                                    Add New
                                </button>
                            </div>
                            <div className="orch-list">
                                {processCategories.length === 0 && (
                                    <div className="orch-list-empty">No categories yet</div>
                                )}
                                {processCategories.map((gb, idx) => (
                                    <div key={gb.id} className="orch-list-item">
                                        <span className="orch-gb-icon" style={{ color: getColor(idx + 2) }}>
                                            <i className="fa-solid fa-tag" aria-hidden="true" />
                                        </span>
                                        <span className="orch-list-name">{gb.title}</span>
                                        <div className="orch-list-actions">
                                            <button type="button" className="orch-icon-btn" title="Edit" onClick={() => openEditPC(gb)}>
                                                <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                                            </button>
                                            <button type="button" className="orch-icon-btn danger" title="Delete" onClick={() => deletePC(gb)}>
                                                <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <span className="orch-count-badge">{pcCount(gb)}</span>

                                    </div>
                                ))}
                            </div>
                        </div>

                    </div>{/* end orch-right */}
                </div>{/* end orch-layout */}

                {/* ════════════ CRUD MODALS ═════════════════════════════════ */}

                {/* Business Area */}
                <ModuleFormViewer
                    handleClose={() => setBAModal(false)}
                    showModal={baModal}
                    modalTitle={selectedBA.id ? "Edit Business Area" : "Add Business Area"}
                    size="lg">
                    <div className="col-12 form-background pt-2 pb-3 px-3">
                        <div className="mb-3">
                            <label className="fw-semibold mt-1">Title <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedBA.title}
                                onChange={e => setSelectedBA(p => ({ ...p, title: e.target.value }))} />
                        </div>
                        <div className="mb-1">
                            <label className="fw-semibold mt-1">Key <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedBA.key}
                                onChange={e => setSelectedBA(p => ({ ...p, key: e.target.value }))} />
                        </div>
                        <div className="mb-1 mt-3">
                            <label className="fw-semibold mt-1">Description</label>
                            <textarea
                                className="form-control mt-1"
                                rows={3}
                                value={selectedBA.description || ""}
                                onChange={e => setSelectedBA(p => ({ ...p, description: e.target.value }))}
                                placeholder="Add business area description"
                            />
                        </div>
                    </div>
                    <div className="modal-footer pe-0">
                        <button className="btn button-theme btn-sm me-2" onClick={saveBA}
                            disabled={!selectedBA.title || !selectedBA.key}>
                            <i className="fa-solid fa-floppy-disk pe-1" />
                            {selectedBA.id ? "Update" : "Save"}
                        </button>
                        <button className="btn button-theme btn-sm" onClick={() => setBAModal(false)}>
                            <i className="fa-solid fa-xmark pe-1" />Close
                        </button>
                    </div>
                </ModuleFormViewer>

                {/* Governing Body */}
                <ModuleFormViewer
                    handleClose={() => setGBModal(false)}
                    showModal={gbModal}
                    modalTitle={selectedGB.id ? "Edit Governing Body" : "Add Governing Body"}
                    size="lg">
                    <div className="col-12 form-background pt-2 pb-3 px-3">
                        <div className="mb-3">
                            <label className="fw-semibold mt-1">Title <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedGB.title}
                                onChange={e => setSelectedGB(p => ({ ...p, title: e.target.value }))} />
                        </div>
                        <div className="mb-1">
                            <label className="fw-semibold mt-1">Key <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedGB.key}
                                onChange={e => setSelectedGB(p => ({ ...p, key: e.target.value }))} />
                        </div>
                    </div>
                    <div className="modal-footer pe-0">
                        <button className="btn button-theme btn-sm me-2" onClick={saveGB}
                            disabled={!selectedGB.title || !selectedGB.key}>
                            <i className="fa-solid fa-floppy-disk pe-1" />
                            {selectedGB.id ? "Update" : "Save"}
                        </button>
                        <button className="btn button-theme btn-sm" onClick={() => setGBModal(false)}>
                            <i className="fa-solid fa-xmark pe-1" />Close
                        </button>
                    </div>
                </ModuleFormViewer>

                {/* Process Category */}
                <ModuleFormViewer
                    handleClose={() => setPCModal(false)}
                    showModal={pcModal}
                    modalTitle={selectedPC.id ? "Edit Process Category" : "Add Process Category"}
                    size="lg">
                    <div className="col-12 form-background pt-2 pb-3 px-3">
                        <div className="mb-3">
                            <label className="fw-semibold mt-1">Title <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedPC.title}
                                onChange={e => setSelectedPC(p => ({ ...p, title: e.target.value }))} />
                        </div>
                        <div className="mb-1">
                            <label className="fw-semibold mt-1">Key <span className="text-danger">*</span></label>
                            <input type="text" className="form-control mt-1" value={selectedPC.key}
                                onChange={e => setSelectedPC(p => ({ ...p, key: e.target.value }))} />
                        </div>
                    </div>
                    <div className="modal-footer pe-0">
                        <button className="btn button-theme btn-sm me-2" onClick={savePC}
                            disabled={!selectedPC.title || !selectedPC.key}>
                            <i className="fa-solid fa-floppy-disk pe-1" />
                            {selectedPC.id ? "Update" : "Save"}
                        </button>
                        <button className="btn button-theme btn-sm" onClick={() => setPCModal(false)}>
                            <i className="fa-solid fa-xmark pe-1" />Close
                        </button>
                    </div>
                </ModuleFormViewer>
                {/* Process quick-edit */}
                <ModuleFormViewer
                    handleClose={() => setProcModal(false)}
                    showModal={procModal}
                    modalTitle="Edit Process"
                    size="lg">
                    <div className="col-12 form-background pt-2 pb-3 px-3">
                        <div className="row">
                            <div className="col-sm-12 mb-3">
                                <label className="fw-semibold mt-1">Title <span className="text-danger">*</span></label>
                                <input type="text" className="form-control mt-1" value={selectedProc.title}
                                    onChange={e => setSelectedProc(p => ({ ...p, title: e.target.value }))} />
                            </div>
                            <div className="col-sm-6 mb-3">
                                <label className="fw-semibold mt-1">Business Area <span className="text-danger">*</span></label>
                                <select className="form-select mt-1" value={selectedProc.business_area}
                                    onChange={e => setSelectedProc(p => ({ ...p, business_area: e.target.value }))}>
                                    <option value="">Select business area…</option>
                                    {businessAreas.map(ba => (
                                        <option key={ba.id} value={ba.key || ba.id}>{ba.title}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-sm-6 mb-3">
                                <label className="fw-semibold mt-1">Governing Body <span className="text-danger">*</span></label>
                                <select className="form-select mt-1" value={selectedProc.process_gov}
                                    onChange={e => setSelectedProc(p => ({ ...p, process_gov: e.target.value }))}>
                                    <option value="">Select governing body…</option>
                                    {governingBodies.map(gb => (
                                        <option key={gb.id} value={gb.key || gb.id}>{gb.title}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-sm-12 d-flex gap-4">
                                <div className="form-check form-switch">
                                    <input type="checkbox" className="form-check-input" role="switch"
                                        id="procIsActive"
                                        checked={selectedProc.is_active === "YES"}
                                        onChange={e => setSelectedProc(p => ({ ...p, is_active: e.target.checked ? "YES" : "NO" }))} />
                                    <label className="form-check-label" htmlFor="procIsActive">Active</label>
                                </div>
                                <div className="form-check form-switch">
                                    <input type="checkbox" className="form-check-input" role="switch"
                                        id="procAllowDraft"
                                        checked={selectedProc.allow_draft === "YES"}
                                        onChange={e => setSelectedProc(p => ({ ...p, allow_draft: e.target.checked ? "YES" : "NO" }))} />
                                    <label className="form-check-label" htmlFor="procAllowDraft">Allow Draft</label>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="modal-footer pe-0">
                        <button className="btn button-theme btn-sm me-2" onClick={saveProc}
                            disabled={!selectedProc.title || !selectedProc.business_area || !selectedProc.category}>
                            <i className="fa-solid fa-floppy-disk pe-1" />
                            Update
                        </button>
                        <button className="btn button-theme btn-sm" onClick={() => setProcModal(false)}>
                            <i className="fa-solid fa-xmark pe-1" />Close
                        </button>
                    </div>
                </ModuleFormViewer>

            </div>
        </ErrorBoundary>
    );
}

export default ProcessWorkspace;
