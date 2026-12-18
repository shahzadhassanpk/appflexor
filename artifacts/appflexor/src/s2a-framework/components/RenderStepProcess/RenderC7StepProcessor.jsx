import { useContext, useEffect, useState } from "react";
import { AppContext } from "../../../AppContext";
import StepProcessor7 from "../../modules/camunda/cam7/StepProcessor7";
import { camundaApi, camundaRequest } from "../../modules/process-monitor/services/camundaApi";

const emptyTask = { id: "" };

async function getTaskWithVariables(taskId) {
    // Match InboxListView: StepProcessor7 owns the authoritative task/form
    // lookup. This request only supplies the process variables to it.
    const taskResponse = await camundaApi.getTask(taskId);
    const task = taskResponse?.task?.data || taskResponse?.task || taskResponse?.data || taskResponse;
    let processInstance = {};

    if (
        !(task?.business_key || task?.businessKey || task?.businessId) &&
        (task?.processInstanceId || task?.process_instance_id)
    ) {
        try {
            processInstance = await camundaApi.getProcessInstance(
                task.processInstanceId || task.process_instance_id,
            );
        } catch (error) {
            console.error(error);
        }
    }
    let variables = {};

    try {
        variables = await camundaRequest(`/task/${encodeURIComponent(taskId)}/variables`);
    } catch (error) {
        console.error(error);
    }

    let taskVariables = variables?.variables || variables?.data || variables || {};
    if (typeof taskVariables === "string") {
        try {
            taskVariables = JSON.parse(taskVariables);
        } catch (error) {
            console.error(error);
            taskVariables = {};
        }
    }

    const getVariableValue = value =>
        value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "value")
            ? value.value
            : value;
    const variableBusinessKey =
        getVariableValue(taskVariables?.business_key) ||
        getVariableValue(taskVariables?.businessKey) ||
        getVariableValue(taskVariables?.form_record_id) ||
        getVariableValue(taskVariables?.formRecordId) ||
        "";
    const resolvedBusinessKey =
        variableBusinessKey ||
        task?.business_key ||
        task?.businessKey ||
        task?.businessId ||
        processInstance?.businessKey ||
        processInstance?.business_key ||
        "";

    return {
        ...task,
        id: taskId,
        task_id: taskId,
        assignee: task?.assignee || task?.assigned_to || "",
        owner: task?.owner || "",
        business_key: resolvedBusinessKey,
        businessKey: resolvedBusinessKey,
        process_instance_id: task?.process_instance_id || task?.processInstanceId || "",
        process_def_key: task?.process_def_key || task?.processDefinitionKey || "",
        formKey: task?.formKey || task?.form_key || "",
        form_key: task?.form_key || task?.formKey || "",
        variables: taskVariables,
    };
}

export default function RenderC7StepProcessor({ taskId }) {
    const appContext = useContext(AppContext);
    const userDetails = appContext?.profile || { username: "" };
    const [task, setTask] = useState(emptyTask);
    const [loading, setLoading] = useState(Boolean(taskId));
    const [taskExists, setTaskExists] = useState(Boolean(taskId));
    const [completed, setCompleted] = useState(false);
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        let active = true;
        if (!taskId) {
            setLoading(false);
            setTaskExists(false);
            return () => { active = false; };
        }
        setLoading(true);
        getTaskWithVariables(taskId)
            .then(nextTask => {
                if (!active) return;
                setTask(nextTask || emptyTask);
                setTaskExists(Boolean(nextTask?.id));
            })
            .catch(error => {
                if (!active) return;
                setTaskExists(false);
                console.error(error);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [taskId, reloadToken]);

    if (loading) return <span>Loading please wait..</span>;
    if (!taskExists) return <div className="col-sm-6 process-step">Assignment does not exist or already been processed.</div>;
    if (completed) return <div className="col-sm-6 process-step">Assignment completed.</div>;

    return (
        <div className="col-sm-6 process-step">
            <StepProcessor7
                task={task}
                userDetails={userDetails}
                saveButtonLabel="Save"
                handleProcessActions={action => {
                    if (action === "COMPLETE") setCompleted(true);
                    if (action === "UPDATE") setReloadToken(token => token + 1);
                }}
                hideHeader={true}
            />
        </div>
    );
}
