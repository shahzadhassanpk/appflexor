import { useContext, useEffect, useState } from "react";
import FormContext from "../Context/FormContext";
import { modeType } from "./Designer";
import RenderPreview from "./RenderPreview";
import RenderFormFields from "../Forms/FormViewer/RenderFormFields";

const PREVIEW_DATA_KEYS = {};

function getPreviewPageList(value) {
    let pages = value;

    if (typeof pages === "string") {
        try {
            pages = JSON.parse(pages);
        } catch {
            return [];
        }
    }

    if (Array.isArray(pages)) return pages;
    if (Array.isArray(pages?.pages)) return pages.pages;
    if (Array.isArray(pages?.multipageDesign)) return pages.multipageDesign;
    if (pages && typeof pages === "object" && pages.design) return [pages];
    if (pages && typeof pages === "object") {
        const pageValues = Object.values(pages);
        if (pageValues.length > 0 && pageValues.every(page => page?.design)) {
            return pageValues;
        }
    }

    return [];
}

function FormPreviewModal() {
    const formContext = useContext(FormContext);
    const formTitle = formContext.selectedForm?.name?.trim();
    const isMultiPage =
        formContext.enableMultiPage ||
        formContext.selectedForm?.enable_multipage === "YES";
    const previewPages = getPreviewPageList(formContext.multipageDesign).map(page =>
        page.id === formContext.selectedFormPage?.id
            ? {
                  ...page,
                  title: formContext.selectedFormPage?.title || page.title,
                  icon: formContext.selectedFormPage?.icon || page.icon,
                  design: {
                      ...page.design,
                      layout: formContext.layout,
                      components: formContext.components,
                      images: formContext.images,
                      htmlCollection: formContext.htmlCollection,
                  },
              }
            : page,
    );
    if (isMultiPage && previewPages.length === 0) {
        previewPages.push({
            ...formContext.selectedFormPage,
            design: {
                layout: formContext.layout,
                components: formContext.components,
                images: formContext.images,
                htmlCollection: formContext.htmlCollection,
            },
        });
    }
    const [toggleModalWindow, setToggleModalWindow] = useState("restore");
    const [previewFormData, setPreviewFormData] = useState({ id: "new" });

    useEffect(() => {
        if (formContext.renderPreview) {
            setPreviewFormData({ id: "new" });
        }
    }, [formContext.renderPreview]);

    const handlePreviewInput = (name, value, _valid, meta = {}) => {
        setPreviewFormData(current => {
            const hasCurrentValue =
                current[name] !== undefined &&
                current[name] !== null &&
                current[name] !== "";

            if (meta.source === "default" && hasCurrentValue) {
                return current;
            }

            return { ...current, [name]: value };
        });
    };

    return (
        <div
            id="form-preview"
            className="s2a-modal modal fade form-preview"
            data-bs-backdrop="static"
            data-bs-keyboard="false">
            <div
                className={`modal-dialog modal-xl ${
                    toggleModalWindow === "maximize"
                        ? "modal-fullscreen"
                        : "modal-xl"
                } `}>
                <div className="modal-content ">
                    <div className="modal-header modal-title">
                        <div className="flex-row d-flex vw-100 justify-content-between align-items-center">
                            <label
                                htmlFor=""
                                className="my-2 h5 form-label">
                                Design Preview - {formTitle || ""}
                            </label>
                            {/* <div className="align-self-center pe-2">
                                <div className="align-self-center btn-group btn-group-sm">
                                    <button
                                        type="button"
                                        className="btn btn-outline-dark fs-5 fa-solid fa-mobile-screen-button"></button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-dark fs-5 fa-solid fa-display"></button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-dark fs-5 fa-solid fa-tablet-screen-button"></button>
                                </div>
                            </div> */}
                            <div className="d-flex">
                                <div
                                    className={`m-2 pointer ${
                                        toggleModalWindow === "maximize"
                                            ? "visually-hidden"
                                            : ""
                                    } `}
                                    onClick={() =>
                                        setToggleModalWindow("maximize")
                                    }
                                    data-bs-toggle="tooltip"
                                    data-bs-title="Maximize window">
                                    <i className="fa-regular fa-window-maximize fs-5"></i>
                                </div>

                                <div
                                    className={`m-2 pointer ${
                                        toggleModalWindow === "restore"
                                            ? "visually-hidden"
                                            : ""
                                    } `}
                                    onClick={() =>
                                        setToggleModalWindow("restore")
                                    }
                                    data-bs-toggle="tooltip"
                                    data-bs-title="Restore Window">
                                    <i className="fa-regular fa-window-restore fs-5"></i>
                                </div>
                                <div
                                    className=""
                                    data-bs-dismiss="modal"
                                    data-bs-toggle="tooltip"
                                    data-bs-title="Close"
                                    onClick={() => {
                                        setTimeout(() => {
                                            formContext.setRenderPreview(false);
                                        }, 500);
                                    }}>
                                    <i className="fa-solid fa-x modal-close fs-5"></i>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="modal-body">
                        {formContext.renderPreview ? (
                            isMultiPage ? (
                                <div className="s2a-form">
                                    <RenderFormFields
                                        multipageDesign={previewPages}
                                        mode={modeType.preview}
                                        formData={previewFormData}
                                        dataKeys={PREVIEW_DATA_KEYS}
                                        handleInputFields={handlePreviewInput}
                                        formDetails={{
                                            formKey: formContext.selectedForm?.form_key,
                                            name: formTitle,
                                            table: formContext.selectedForm?.table,
                                            datasource: formContext.selectedForm?.datasource,
                                            useprefix: formContext.selectedForm?.useprefix,
                                            enableMultipage: isMultiPage ? "YES" : "NO",
                                            tabsPosition: formContext.selectedForm?.tabs_position,
                                        }}
                                    />
                                </div>
                            ) : (
                                <RenderPreview
                                    layout={formContext.layout}
                                    components={formContext.components}
                                    images={formContext.images}
                                    htmlCollection={formContext.htmlCollection}
                                    mode={modeType.preview}
                                    modeType={modeType}
                                    formData={previewFormData}
                                    dataKeys={PREVIEW_DATA_KEYS}
                                    handleInputFields={handlePreviewInput}
                                />
                            )
                        ) : null}
                    </div>
                    {/* <div className="modal-footer">
                    <button
                        type="button"
                        className="btn button-theme "
                        onClick={() => generateTable()}
                    >
                        Save
                    </button>
                </div> */}
                </div>
            </div>
        </div>
    );
}

export default FormPreviewModal;
