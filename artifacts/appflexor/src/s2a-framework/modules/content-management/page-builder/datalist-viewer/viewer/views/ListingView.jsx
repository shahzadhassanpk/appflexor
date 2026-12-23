import { useRef, useState, useEffect } from "react";

const ListingView = props => {
    const {
        page,
        prepareRow,
        titleShowingFields,
        handleListEdit,
        selectedObject,
        viewType = "LIST",
    } = props;

    const [selectedRow, setSelectedRow] = useState({});
    const listingRef = useRef(null);

    useEffect(() => {
        if (selectedObject?.id) {
            setSelectedRow(selectedObject);
        }
    }, [selectedObject]);

    function renderCell(cell, cellIndex, isHeading = false) {
        const db_column =
            typeof cell.column.Header !== "function"
                ? cell.column.Header
                : cell.column.id || "";

        return (
            <div
                {...cell.getCellProps()}
                key={cell.column.id || cellIndex}
                className={`s2a-list-data s2a-list-field ${cell?.column?.className || ""} ${isHeading ? "heading" : ""}`}
                title={
                    titleShowingFields[cell.column.datatype] ? cell.value : ""
                }
                data-cell={db_column}
                onClick={event => {
                    if (cell.column.className?.includes("allactions")) {
                        event.stopPropagation();
                    }
                }}>
                <span className="s2a-list-field-label">
                    {typeof cell.column.Header === "string"
                        ? cell.column.Header
                        : db_column}
                </span>
                <div
                    className={`s2a-cell ${cell.column.className || ""}`}
                    title={cell.column.Header}>
                    <span>{cell.render("Cell")}</span>
                </div>
            </div>
        );
    }

    return (
        <div
            className={`s2a-list s2a-scroll enable-scroll s2a-list--${String(viewType).toLowerCase()}`}
            ref={listingRef}>
            {/* <div className="s2a-gallery table-container s2a-react-table"> */}
            {page.map((row, i) => {
                prepareRow(row);
                return (
                    <div
                        {...row.getRowProps()}
                        key={row.id || row.original?.id || i}
                        className={`list-item s2a-list-item ${
                            selectedRow?.id === row?.original?.id
                                ? "active"
                                : ""
                        }`}
                        onClick={() => {
                            handleListEdit(row);
                            setSelectedRow(row.original);
                        }}>
                        {row.cells[0] && renderCell(row.cells[0], 0, true)}
                        <div className="s2a-list-fields">
                            {row.cells.slice(1).map((cell, cellIndex) =>
                                renderCell(cell, cellIndex + 1),
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default ListingView;
