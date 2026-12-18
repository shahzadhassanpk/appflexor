import { useEffect, useState } from "react";
import StepProcessor8 from "../../modules/camunda/cam8/StepProcessor8";
import { getTask } from "../../modules/camunda/cam8/camunda8Api";

const emptyTask = { id: "" };

export default function RenderC8StepProcessor({ taskId }) {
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
        getTask(taskId)
            .then(nextTask => {
                if (!active) return;
                setTask(nextTask || emptyTask);
                setTaskExists(Boolean(nextTask));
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

    if (loading) return <span>Loading..</span>;
    if (!taskExists) return <div className="col-sm-6 process-step">Assignment does not exist or already been processed.</div>;
    if (completed) return <div className="col-sm-6 process-step">Assignment completed.</div>;

    return (
        <div className="col-sm-6 process-step">
            <StepProcessor8
                task={task}
                handleProcessActions={action => {
                    if (action === "COMPLETE") setCompleted(true);
                    if (action === "UPDATE") setReloadToken(token => token + 1);
                }}
                hideHeader={true}
            />
        </div>
    );
}
