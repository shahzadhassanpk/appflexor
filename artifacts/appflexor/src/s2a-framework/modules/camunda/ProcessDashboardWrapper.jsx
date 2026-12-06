import { lazy, Suspense, useContext } from "react";
import { AppContext } from "../../../AppContext";

const Camunda7ProcessDashboard = lazy(() =>
    import("./cam7/ProcessDashboard/index"),
);
const Camunda8ProcessDashboard = lazy(() =>
    import("./cam8/ProcessDashboard/index"),
);

/* eslint-disable react/prop-types */
export default function ProcessDashboardWrapper(props) {
    const appContext = useContext(AppContext);
    const processEngine = String(
        appContext?.tenantSubscription?.process_engine || "CAMUNDA_SEVEN",
    ).toUpperCase();
    const Dashboard = processEngine === "CAMUNDA_EIGHT"
        ? Camunda8ProcessDashboard
        : Camunda7ProcessDashboard;

    return (
        <Suspense fallback={<div className="p-4 text-muted">Loading process dashboard...</div>}>
            <Dashboard {...props} />
        </Suspense>
    );
}
