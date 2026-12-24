import axios from "axios";
import React, { useDebugValue, useEffect, useRef, useState } from "react";
import { Modal } from "react-bootstrap";
import { ErrorBoundary } from "../../../../../../utils/ErrorBoundry";
import { evaluateExpression } from "../../../../../content-management/page-builder/datalist-viewer/datalist-filter-helpers/DatalistFilters";
import FileUploaderPropsEditor from "../../props-editors/FileUploaderPropsEditor";
import FilePreview from "./FilePreview";
import "./FileUploader.css";
/**
 *
 *
 * @param {mode,modeType, label, handleChangeEvent} props
 * @returns {object}
 */

const status = {
    uploaded: "UPLOADED",
    deleted: "DELETED",
    added: "ADDED",
};

function FileUploader(props) {
    const [obj, setObj] = useState({});
    const [message, setMessage] = useState("");
    const [metaData, setMetaData] = useState({});
    const [componentData, setComponentData] = useState({});
    const [filesCollection, setFilesCollection] = useState([]);
    const [encodedFilesCollection, setEncodedFilesCollection] = useState([]);
    const [visible, setVisible] = useState(true);
    const [disable, setDisable] = useState(false);
    const [data, setData] = useState({});
    const [show, setShow] = useState(false);
    const classes = componentData?.classes ?? "";
    const dbColumnAsClass = componentData?.db_column ?? "";
    const [toggleModalWindow, setToggleModalWindow] = useState("restore");
    const [previewFile, setPreviewFile] = useState(null);
    const [zoom, setZoom] = useState(1);

    useEffect(() => {
        if (props.mode !== props.modeType.design) {
            try {
                let visibleExp = props.component.data.condition;
                let disableExp = props.component.data.disabled;
                if (disableExp && disableExp !== "") {
                    setDisable(
                        evaluateExpression({ expression: disableExp }, data),
                    );
                } else {
                    setDisable(false);
                }
                if (visibleExp && visibleExp !== "") {
                    setVisible(
                        !evaluateExpression({ expression: visibleExp }, data),
                    );
                } else {
                    setVisible(true);
                }
            } catch (error) {
                console.log(error);
            }
        }
    }, [
        data,
        props.mode,
        props.modeType,
        props.component?.data?.disabled,
        props.component?.data?.condition,
    ]);
    // const [fileNameMapping, setFileNameMapping] = useState({});
    // const [fileStatusMapping, setFileStatusMapping] = useState({});

    const encodeCompleted = useRef(false);

    useEffect(() => {
        if (props.component && props.component.data) {
            setComponentData(props.component.data);

            let key = props.component.data.db_column;
            let value = props.component.data.value;

            setObj({
                [key]: value,
            });

            if (key && value && props.handleInputFields) {
                props.handleInputFields(key, value);
            }
        }
    }, [props.component.data]);

    useEffect(() => {
        if (!props.formData || isEmpty(props.formData)) {
            return;
        }

        let key = props.component.data.db_column;

        setObj(prev => ({
            ...prev,
            [key]: props.formData[key],
        }));

        let tempStr = props.formData[key];

        if (typeof tempStr === "string") {
            let _tempArr = tempStr.split(";");
            let tempArr = [];

            _tempArr.forEach(element => {
                if (!tempArr.includes(element)) {
                    tempArr.push(element);
                }
            });
            if (tempArr.length > 0) {
                let finalArr = [];
                for (let i = 0; i < tempArr.length; i++) {
                    if (tempArr[i] !== "") {
                        finalArr.push({
                            id: props.formData["id"],
                            column: key,
                            name: tempArr[i],
                            table: metaData.table,
                            status: status.uploaded,
                        });
                    }
                }
                setFilesCollection(finalArr);
            }
        }
        setData(props.formData);
        setPreviewFile(null);
    }, [props.formData?.id, metaData]);

    useEffect(() => {
        if (props.formDetails) {
            setMetaData(props.formDetails);
        }
    }, [props.formDetails]);

    useEffect(() => {
        if (props.fileNameMapping) {
            const map = props.fileNameMapping;
            const keys = Object.keys(map);
            const values = Object.values(map);

            if (keys && values) {
                let updatedArr = filesCollection.map(file => {
                    if (keys.includes(file.column)) {
                        // let currentFileState = filesCollection.find(
                        //     (el) => el.name === file.name
                        // );
                        if (values.toString().includes(file.name)) {
                            file.status = status.added;
                        } else {
                            file.status = status.uploaded;
                        }
                    }
                    return file;
                });
                setFilesCollection(updatedArr);
            }
        }
    }, [props.fileNameMapping]);

    useEffect(() => {
        if (encodeCompleted.current) {
            // console.log(filesCollection);
            // console.log(encodedFilesCollection);

            let filesCollectionStr = JSON.stringify(filesCollection);
            let encodedFilesCollectionStr = JSON.stringify(
                encodedFilesCollection,
            );

            if (props.handleInputFields) {
                props.handleInputFields(
                    componentData.db_column,
                    filesCollectionStr,
                    true,
                    "file",
                    encodedFilesCollectionStr,
                );
                // if (props.handleOnFieldBlur) {
                //     props.handleOnFieldBlur(
                //         "FILE",
                //         encodedFilesCollectionStr,
                //         filesCollectionStr,
                //     );
                // }
            }
            encodeCompleted.current = false;
        }
    }, [encodeCompleted, filesCollection, encodedFilesCollection]);

    function checkIfFileAlreadyExists(fileName) {
        let doExists = false;

        filesCollection.map(file => {
            if (file.name.includes(fileName)) doExists = true;
        });

        return doExists;
    }

    function handleChange(event) {
        let key = event.target.id;
        // Snapshot File objects before the input is cleared so async FileReader
        // callbacks can still read the selected files.
        let filesSelected = Array.from(event.target.files || []);
        let fileNames = "";
        let fileDataObj = {};

        let fileEncodeCounter = 0;
        for (let i = 0; i < filesSelected.length; i++) {
            let fileReader = new FileReader();
            let fileName = filesSelected[i].name;

            if (!checkIfFileAlreadyExists(fileName)) {
                fileNames += fileName + ";";

                fileReader.onload = fileLoadedEvent => {
                    fileEncodeCounter++;
                    // data: base64
                    let name = filesSelected[i].name;
                    let content = fileLoadedEvent.target.result;
                    let newArr = content.split("base64,");
                    let encodedData = "";
                    if (newArr[1]) {
                        encodedData = newArr[1];
                    }
                    // tempArr.push({
                    //     fileName: name,
                    //     content: content,
                    // });
                    let multiple =
                        componentData.multi_file === "YES" ? true : false;

                    if (multiple) {
                        setEncodedFilesCollection(prev => {
                            return [
                                ...prev,
                                {
                                    fileName: name,
                                    content: encodedData,
                                    column: key,
                                },
                            ];
                        });

                        setFilesCollection(prev => {
                            return [
                                ...prev,
                                {
                                    id: props.formData["id"],
                                    column: key,
                                    name,
                                    size: filesSelected[i].size,
                                    table: metaData.table,
                                    previewUrl: content,
                                    status: status.added,
                                },
                            ];
                        });
                    } else {
                        setEncodedFilesCollection(prev => {
                            return [
                                {
                                    fileName: name,
                                    content: encodedData,
                                    column: key,
                                },
                            ];
                        });

                        setFilesCollection(prev => {
                            return [
                                {
                                    id: props.formData["id"],
                                    column: key,
                                    name,
                                    size: filesSelected[i].size,
                                    table: metaData.table,
                                    previewUrl: content,
                                    status: status.added,
                                },
                            ];
                        });
                    }

                    if (filesSelected.length === fileEncodeCounter) {
                        encodeCompleted.current = true;
                    }

                    // fileDataObj[name] = "Something 64 like";
                };

                fileReader.readAsDataURL(filesSelected[i]);
            }
        }

        setObj(prev => ({
            ...prev,
            [key]: fileNames,
        }));

        // let fileDataStr = JSON.stringify(fileDataObj);

        // this `handleInputFields` will be provided by Parent component
        // if (props.handleInputFields) {
        //     props.handleInputFields(
        //         componentData.db_column,
        //         fileNames,
        //         isValid,
        //         "file",
        //         fileDataStr
        //     );
        // }
    }

    function removeFileNew(file) {
        const newArr = filesCollection.filter(
            currentFile => currentFile.name !== file.name,
        );

        setFilesCollection(newArr);

        // let newArr2 = encodedFilesCollection.map((currenFile) => {
        //     if (file.name === currenFile.name) {
        //         currenFile.status = status.deleted;
        //     }
        //     return currenFile;
        // });

        const newArr2 = encodedFilesCollection.filter(
            currentFile => currentFile.fileName !== file.name,
        );

        setEncodedFilesCollection(newArr2);

        encodeCompleted.current = true;

        // deleteFile(file);
    }

    function removeFile(file) {
        let newArr = filesCollection.filter(currenFile => {
            if (file.name === currenFile.name) {
                return false;
            }
            return true;
        });

        setFilesCollection(newArr);

        let newArr2 = encodedFilesCollection.filter(currenFile => {
            if (file.name === currenFile.name) {
                return false;
            }
            return true;
        });

        setEncodedFilesCollection(newArr2);

        encodeCompleted.current = true;

        deleteFile(file);
    }

    function deleteFile(file) {
        const config = {
            headers: {
                "Content-Type": "multipart/form-data",
            },
        };
        try {
            axios
                .delete(
                    `/file/service/${file.table}/${file.id}/${file.name}`,
                    config,
                )
                .then(function (response) { });
        } catch (e) {
            console.error("Error while sending delete request:" + e);
        }
    }

    const Error = () => {
        return <div>Error occurred in File Uploader.</div>;
    };

    // utils
    function isEmpty(obj) {
        for (var prop in obj) {
            if (obj.hasOwnProperty(prop)) return false;
        }
        return true;
    }

    if (isEmpty(componentData))
        return (
            <div className="mb-3 p-3">
                <label className="form-label">File Uploader</label>
                <input
                    type="text"
                    className="form-control form-control-sm"
                    disabled
                />
            </div>
        );

    const userDefineClasses = () => {
        let result = "";
        if (props.mode !== props.modeType.design) {
            result = classes + " " + dbColumnAsClass;
        }
        return result;
    };

    return (
        <ErrorBoundary render={() => Error}>
            {visible && (
                <div className={"s2a-file-uploader " + userDefineClasses()}>
                    {props.mode &&
                        props.modeType &&
                        props.mode === props.modeType.design && (
                            <span
                                className="m-2 fa-regular fa-pen-to-square mx-1 pointer"
                                onClick={() => setShow(true)}></span>
                        )}
                    {!props.isInDatalistMode && (
                        <label className="form-label s2a-file-uploader__label">
                            {componentData.label
                                ? componentData.label
                                : "File Uploader"}
                            {componentData.required &&
                                componentData.required === "YES" && (
                                    <span className="text-danger">
                                        &nbsp;*
                                    </span>
                                )}
                        </label>
                    )}
                    <div className="file-uploader-input">
                        {props.mode &&
                            props.modeType &&
                            (props.mode === props.modeType.render ||
                                props.mode === props.modeType.preview) && (
                                (componentData.multi_file === "YES" ||
                                    !filesCollection.some(
                                        file => file.status !== status.deleted,
                                    )) && <Uploader
                                    multiple={componentData.multi_file === "YES"}
                                    id={componentData.db_column}
                                    onChange={handleChange}
                                    disabled={componentData.readonly === "YES" || disable}
                                />
                            )}
                        {props.mode &&
                            props.modeType &&
                            (props.mode === props.modeType.design ||
                                props.mode === props.modeType.readonly) && (
                                <Uploader
                                    multiple={componentData.multi_file === "YES"}
                                    id={componentData.db_column}
                                    disabled={props.mode === props.modeType.readonly}
                                    designMode={props.mode === props.modeType.design}
                                />
                            )}
                        {props.mode &&
                            props.modeType &&
                            (props.mode === props.modeType.design ||
                                props.mode === props.modeType.readonly ||
                                props.mode === props.modeType.preview) && (
                                <div className="d-flex flex-wrap">
                                    {filesCollection.map(file => (
                                        <FileBadge
                                            key={file.name}
                                            file={file}
                                            recordId={props.formData?.id}
                                            removeFile={removeFile}
                                            setPreviewFile={setPreviewFile}
                                        />
                                    ))}
                                </div>
                            )}
                        {props.mode &&
                            props.modeType &&
                            props.mode === props.modeType.render && (
                                <>
                                    {/* <input
                            type="text"
                            className={`form-control form-control-sm ${
                                componentData.required && componentData.required === "YES"
                                    ? obj[componentData.db_column] === ""
                                        ? "form-control-danger"
                                        : ""
                                    : ""
                            } `}
                            id={componentData.db_column && componentData.db_column}
                            // value={obj[obj.key] ? obj[obj.key] : ""}
                            value={obj[componentData.db_column]}
                            onChange={handleChange}
                            disabled={props.mode && props.mode === props.modeType.design}
                        /> */}

                                    <div className="d-flex flex-wrap">
                                        {filesCollection.map(file => (
                                            <FileBadge
                                                key={file.name}
                                                file={file}
                                                recordId={props.formData?.id}
                                                removeFile={file.status === status.added ? removeFileNew : removeFile}
                                                setPreviewFile={setPreviewFile}
                                                mode="readonly"
                                            />
                                        ))}
                                    </div>
                                    {/* <div className="mt-1">
                                    {filesCollection.length > 0
                                        ? `${filesCollection.length} files`
                                        : ``}
                                </div> */}
                                    {/* <UploaderOld
                                componentData={componentData}
                                tableName={metaData.table}
                            /> */}
                                    <p className="text-danger">
                                        {message && <span>{message}</span>}
                                    </p>

                                    {/* <code>{JSON.stringify(obj)}</code> */}
                                </>
                            )}
                    </div>
                </div>
            )}
            <Modal
                className="s2a-modal"
                show={show}
                size="lg"
                onHide={() => setShow(false)}
                backdrop="static"
                keyboard={false}
                animation={true}
                fullscreen={toggleModalWindow === "maximize"}>
                <Modal.Header>
                    <Modal.Title className="modal-title">
                        <span>Edit File Uploader</span>
                        <div className="d-flex">
                            <div
                                className={`${toggleModalWindow === "maximize"
                                        ? "visually-hidden"
                                        : ""
                                    } `}
                                onClick={() => setToggleModalWindow("maximize")}
                                data-bs-toggle="tooltip"
                                data-bs-title="Maximize window">
                                <i className="fa-regular fa-window-maximize modal-resize"></i>
                            </div>
                            <div
                                className={`${toggleModalWindow === "restore"
                                        ? "visually-hidden"
                                        : ""
                                    } `}
                                onClick={() => setToggleModalWindow("restore")}
                                data-bs-toggle="tooltip"
                                data-bs-title="Restore Window">
                                <i className="fa-regular fa-window-restore modal-resize"></i>
                            </div>
                            <i
                                className="fa-solid fa-xmark modal-close"
                                onClick={() => setShow(false)}></i>
                        </div>
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <FileUploaderPropsEditor setShow={setShow} />
                </Modal.Body>
            </Modal>
            {previewFile && (
                <FilePreview
                    previewFile={previewFile}
                    setPreviewFile={setPreviewFile}></FilePreview>
            )}
        </ErrorBoundary>
    );
}

function FileBadge({ file, recordId, removeFile, setPreviewFile, mode }) {
    const fileName = String(file?.name || "");
    const ext = fileName.split("?")[0].split(".").pop().toLowerCase();
    const isImage = ["jpg", "jpeg", "png", "gif", "bmp", "webp"].includes(ext);
    const isPdf = ext === "pdf";
    const isCsv = ext === "csv";
    const fileStatus = String(file?.status || status.uploaded).toUpperCase();
    const fileId = file?.id ?? recordId;
    const canPreview =
        Boolean(file?.previewUrl) ||
        (fileId !== undefined && fileId !== null && fileStatus === status.uploaded);
    const fileSize = formatFileSize(file?.size);
    return (
        <div className="s2a-file-uploader__file">
            <div className="d-flex gap-2 align-items-center s2a-file-uploader__file-details">
                <i className="bi bi-file-earmark-check s2a-file-uploader__file-icon" aria-hidden="true"></i>
                <div className="s2a-file-uploader__file-info">
                    <div className="s2a-file-uploader__file-name" title={fileName}>{fileName}</div>
                </div>
            </div>
            <div className="s2a-file-uploader__file-actions">
                <div className="s2a-file-uploader__file-status">
                    <span>
                        {fileStatus === status.added
                            ? fileSize || "Ready to upload"
                            : fileStatus === status.deleted
                                ? "Marked for removal"
                                : fileSize
                                    ? `${fileSize} • Uploaded`
                                    : "Uploaded"}
                    </span>
                    {fileStatus === status.uploaded && <span className="s2a-file-uploader__status-badge"><i className="bi bi-check-circle-fill" aria-hidden="true"></i> Saved</span>}
                </div>
                {(isPdf || isImage || isCsv) && canPreview && (
                    <button type="button" className="s2a-file-uploader__action" onClick={() => setPreviewFile({ ...file, id: fileId })} title="Preview file">
                        <i className="bi bi-eye fs-5" aria-hidden="true"></i><span>Preview</span>
                    </button>
                )}
                {fileId !== undefined && fileId !== null && fileStatus === status.uploaded && (
                    <a className="s2a-file-uploader__action" title="Download file" href={`/file/service/${file.table}/${fileId}/${file.name}`}>
                        <i className="fa-solid fa-file-arrow-down" aria-hidden="true"></i><span>Download</span>
                    </a>
                )}
                {mode === "readonly" && (
                    <button type="button" className="s2a-file-uploader__action is-danger" title="Remove file" onClick={() => removeFile(file)}>
                        <i className="fa-regular fa-trash-can" aria-hidden="true"></i><span>Remove</span>
                    </button>
                )}
            </div>
        </div>
    );
}

function formatFileSize(size) {
    const bytes = Number(size);
    if (!Number.isFinite(bytes) || bytes < 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Uploader({ id, onChange, disabled, multiple, designMode = false }) {
    const [isDragging, setIsDragging] = useState(false);
    const inputRef = useRef(null);
    const handleBrowse = event => {
        onChange?.(event);
        event.target.value = "";
    };

    const handleDrop = e => {
        e.preventDefault();
        setIsDragging(false);
        if (disabled) return;

        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
            const event = { target: { files, id } };
            onChange?.(event);
        }
    };

    return (
        <div
            className={`s2a-file-uploader__dropzone${isDragging ? " is-dragging" : ""} ${disabled && !designMode ? " is-disabled" : ""} ${designMode ? " is-design" : ""}`}
            onDragEnter={e => { e.preventDefault(); if (!disabled) setIsDragging(true); }}
            onDragOver={e => e.preventDefault()}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false); }}
            onDrop={handleDrop}>
            <input
                ref={inputRef}
                type="file"
                id={id}
                className="visually-hidden"
                onChange={handleBrowse}
                disabled={disabled}
                multiple={multiple}
            />
            <i className="fa-solid fa-cloud-arrow-up fs-4" aria-hidden="true"></i>
            <div className="s2a-file-uploader__drop-copy">
                <span><strong>Drag &amp; drop</strong> files here or browse</span>
                <small>{multiple ? "Choose multiple documents from your device" : "Choose a document from your device"}</small>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()} disabled={disabled}>
                {multiple ? "Add files" : "Choose file"}
            </button>
        </div>
    );
}

function SimpleUploader({ id, type = "file", onChange, disabled, multiple }) {
    const handleClick = () => {
        document.getElementById(id)?.click();
    };

    return (
        <>
            {/* Hidden File Input */}
            <input
                type={type}
                id={id}
                style={{ display: "none" }}
                onChange={onChange}
                disabled={disabled}
                multiple={multiple}
            />

            {/* Upload Icon */}
            <i
                className="fa-solid fa-upload fs-4 cursor-pointer"
                onClick={handleClick}
                title="Upload"
                role="button"
                aria-label="Upload file"></i>
        </>
    );
}

// function Uploader({
//     id,
//     className,
//     type,
//     value,
//     onChange,
//     disabled,
//     multiple,
// }) {
//     return (
//         <>
//             <input
//                 type={type}
//                 className={className}
//                 id={id}
//                 value={value}
//                 onChange={onChange}
//                 disabled={disabled}
//                 multiple={multiple}
//             />

//             {/* <code>{JSON.stringify(value)}</code> */}
//         </>
//     );
// }

export default FileUploader;
