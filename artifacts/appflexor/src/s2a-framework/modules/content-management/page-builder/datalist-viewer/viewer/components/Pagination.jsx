import React from "react";

const Pagination = ({
    viewType = "TABLE",
    gotoPage,
    canPreviousPage,
    previousPage,
    pageOptions,
    pageIndex,
    canNextPage,
    nextPage,
    pageSize,
    setPageSize,
    pageArray,
    totalRows,
}) => {
    const startRow = totalRows === 0 ? 0 : pageIndex * pageSize + 1;
    const endRow = Math.min((pageIndex + 1) * pageSize, totalRows);

    const getVisiblePages = () => {
        const total = pageOptions.length;
        if (total === 0) return [];
        if (total <= 6) return pageOptions;

        const pages = new Set(
            [0, total - 1, pageIndex, pageIndex - 1, pageIndex + 1].filter(
                page => page >= 0 && page < total,
            ),
        );
        return Array.from(pages).sort((left, right) => left - right);
    };

    const pages = getVisiblePages();

    return (
        <div
            className={`s2a-dl-pagination s2a-dl-pagination--${String(viewType).toLowerCase()}`}>
            <div className="s2a-dl-pag-summary">
                <span className="s2a-dl-pag-info">
                    Showing {startRow}–{endRow} of {totalRows}
                </span>
                <label className="s2a-dl-pag-rows">
                    <span>Rows</span>
                    <select
                        aria-label="Rows per page"
                        value={pageSize}
                        onChange={event =>
                            setPageSize(Number(event.target.value))
                        }>
                        {pageArray.map(size => (
                            <option key={size} value={size}>
                                {size}
                            </option>
                        ))}
                    </select>
                </label>
            </div>

            <nav className="s2a-dl-pag-nav" aria-label="Pagination">
                <button
                    className="s2a-dl-pag-prev"
                    onClick={previousPage}
                    disabled={!canPreviousPage}
                    aria-label="Previous page">
                    <i className="fa-solid fa-angle-left" aria-hidden="true" />
                    <span className="s2a-pag-button-text">Previous</span>
                </button>

                {pages.map((page, index) => {
                    const previous = pages[index - 1];
                    return (
                        <React.Fragment key={page}>
                            {previous !== undefined && page - previous > 1 && (
                                <span className="s2a-dl-pag-ellipsis">…</span>
                            )}
                            <button
                                className={`s2a-dl-pag-num${page === pageIndex ? " s2a-pag-active" : ""}`}
                                onClick={() => gotoPage(page)}
                                aria-current={page === pageIndex ? "page" : undefined}
                                aria-label={`Page ${page + 1}`}>
                                {page + 1}
                            </button>
                        </React.Fragment>
                    );
                })}

                <button
                    className="s2a-dl-pag-next"
                    onClick={nextPage}
                    disabled={!canNextPage}
                    aria-label="Next page">
                    <span className="s2a-pag-button-text">Next</span>
                    <i className="fa-solid fa-angle-right" aria-hidden="true" />
                </button>
            </nav>
        </div>
    );
};

export default Pagination;
